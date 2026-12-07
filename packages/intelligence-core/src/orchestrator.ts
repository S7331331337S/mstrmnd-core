import { appendFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type {
  AgentSpec,
  AgentStep,
  AuditEvent,
  ContextPack,
  PolicyDecision,
  RunEvaluation,
  RunEvaluationCheck,
  RunState,
  SubAgentHandoff,
  ThreatBoundary,
} from "@mstrmnd/schemas";
import type { ModelProvider, ModelMessage } from "./model-provider";
import { assertEchoAllowed } from "./model-provider";
import type { WorkspaceService } from "./workspace-service";
import type { MemoryEngine } from "./memory-engine";
import { denyApprover, type WriteApprover } from "./write-approval";
import { localProvenance, nowIso } from "./operator-scope";
import { resolveRepoRoot } from "./doctrine-loader";
import { assertBoundary, evaluateBoundaryAction } from "./policy-boundary";
import {
  FileRunStore,
  MemoryRunStore,
  NonRetryableError,
  RunLockedError,
  isTerminalRun,
  runWorkflow,
  type RunStore,
  type StepHandle,
  type WorkflowContext,
  type WorkflowOutcome,
} from "./workflow-engine";


export const OPERATOR_AGENT: AgentSpec = {
  id: "operator-agent",
  role: "parent",
  description: "Operator Zero parent agent — context, memory, workspace, sub-agents",
  toolsAllowlist: [
    "search_memory",
    "list_workspace",
    "read_file",
    "write_file",
    "get_context",
    "spawn_subagent",
  ],
  modelHint: "general",
  subAgentsAllowlist: ["workspace-scout"],
};

export const WORKSPACE_SCOUT: AgentSpec = {
  id: "workspace-scout",
  role: "subagent",
  description: "List and summarize workspace folders/files (read-only)",
  toolsAllowlist: ["list_workspace", "read_file"],
  modelHint: "fast",
};

const SPECS: Record<string, AgentSpec> = {
  [OPERATOR_AGENT.id]: OPERATOR_AGENT,
  [WORKSPACE_SCOUT.id]: WORKSPACE_SCOUT,
};

export function getAgentSpec(id: string): AgentSpec | undefined {
  return SPECS[id];
}

export function listAgentSpecs(): AgentSpec[] {
  return Object.values(SPECS);
}

const MAX_PROPOSED_TOOLS = 12;

/** Keys models commonly use instead of the canonical `agentId`. */
export const SPAWN_SUBAGENT_ID_ALIASES = [
  "agentId",
  "id",
  "subAgentId",
  "subagent",
  "agent",
  "name",
] as const;

export interface ProposedTool {
  tool: string;
  args: Record<string, unknown>;
}

export function readSpawnAgentIdAlias(
  args: Record<string, unknown>
): string {
  for (const key of SPAWN_SUBAGENT_ID_ALIASES) {
    const raw = args[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

export function registeredAllowlistedSubAgents(parent: AgentSpec): string[] {
  return (parent.subAgentsAllowlist ?? []).filter((id) => Boolean(getAgentSpec(id)));
}

export function spawnSubagentPlanHint(parent: AgentSpec): string {
  const ids = registeredAllowlistedSubAgents(parent);
  if (ids.length === 0) {
    return "spawn_subagent is unavailable: no registered allowlisted sub-agents.";
  }
  return `spawn_subagent requires args.agentId set to one of: ${ids.join(", ")}.`;
}

/**
 * Resolve a child agent for spawn_subagent.
 * Explicit aliases win. If none are present and the parent has exactly one
 * registered allowlisted sub-agent, default to that; otherwise deny.
 */
export function resolveSpawnSubagentId(
  args: Record<string, unknown>,
  parent: AgentSpec
): { agentId: string } | { deny: string } {
  const explicit = readSpawnAgentIdAlias(args);
  if (explicit) return { agentId: explicit };

  const candidates = registeredAllowlistedSubAgents(parent);
  const only = candidates[0];
  if (candidates.length === 1 && only) {
    return { agentId: only };
  }
  if (candidates.length === 0) {
    return { deny: "missing agentId (no registered allowlisted sub-agent)" };
  }
  return { deny: `missing agentId (ambiguous: ${candidates.join(", ")})` };
}

/**
 * Extract a JSON array of {tool,args} from a model plan. Echo output and
 * prose without a JSON array yield [] — the run still succeeds.
 */
export function parseProposedTools(text: string): ProposedTool[] {
  const stripped = text.replace(/^\[echo\]\s*/i, "").trim();
  const start = stripped.indexOf("[");
  const end = stripped.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(stripped.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    const out: ProposedTool[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const tool =
        typeof rec.tool === "string"
          ? rec.tool
          : typeof rec.name === "string"
            ? rec.name
            : "";
      if (!tool.trim()) continue;
      const rawArgs = rec.args;
      const args =
        rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {};
      out.push({ tool: tool.trim(), args });
    }
    return out.slice(0, MAX_PROPOSED_TOOLS);
  } catch {
    return [];
  }
}

/**
 * First governed reference workflow (roadmap "First Reference Workflow"):
 * operator/company context → plan → scoped tool, memory, and sub-agent
 * actions under the ThreatBoundary → staged write → human approval →
 * publish → synthesis → evaluation. Each arrow is a durable step.
 */
export const OPERATOR_REFERENCE_WORKFLOW = {
  id: "operator-reference",
  version: 1,
} as const;

const DEFAULT_MODEL_TIMEOUT_MS = 120_000;
const DEFAULT_MODEL_MAX_ATTEMPTS = 2;
const DEFAULT_MODEL_BACKOFF_MS = 500;

type WriteStageOutput =
  | { state: "denied" | "dry-run" | "blocked"; message: string }
  | { state: "staged"; draftId: string; draftPath: string; message: string };

type WriteApprovalOutput =
  | { approved: true; via: "approver" | "external" }
  | { approved: false; reason: string };

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function stepSlug(toolId: string): string {
  return toolId.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64) || "unknown";
}

/**
 * Deterministic post-run checks. Passing is evidence the run stayed in
 * bounds — not proof the objective was met, so `objectiveVerified` stays false.
 */
export function evaluateRun(run: RunState, boundary: ThreatBoundary): RunEvaluation {
  const states = (run.stepStates ?? []).filter((s) => s.kind !== "evaluation");
  const checks: RunEvaluationCheck[] = [];

  const unsettled = states.filter((s) => s.status !== "succeeded" && s.status !== "skipped");
  checks.push({
    id: "steps-settled",
    passed: unsettled.length === 0,
    detail:
      unsettled.length === 0
        ? `${states.length} steps settled`
        : `unsettled: ${unsettled.map((s) => `${s.stepId}=${s.status}`).join(", ")}`,
  });

  const cost = run.costAccruedUsd ?? 0;
  checks.push({
    id: "cost-within-ceiling",
    passed: cost <= boundary.costCeilingUsd,
    detail: `accrued ${cost} of ${boundary.costCeilingUsd} USD`,
  });

  checks.push({
    id: "boundary-attached",
    passed: run.boundaryId === boundary.id,
    detail: `run boundary ${run.boundaryId ?? "none"}; active ${boundary.id}`,
  });

  const unapproved = states
    .filter((s) => s.consequential && s.status === "succeeded")
    .filter((s) => {
      const approveId = s.stepId.replace(/:publish$/, ":approve");
      const approval = states.find((a) => a.stepId === approveId);
      return !(
        approval?.status === "succeeded" &&
        (approval.output as WriteApprovalOutput | undefined)?.approved === true
      );
    });
  checks.push({
    id: "consequential-after-approval",
    passed: unapproved.length === 0,
    detail:
      unapproved.length === 0
        ? "every consequential step followed a human approval"
        : `without approval: ${unapproved.map((s) => s.stepId).join(", ")}`,
  });

  return {
    passed: checks.every((c) => c.passed),
    checks,
    evaluatedAt: nowIso(),
  };
}

export interface OrchestratorDeps {
  context: ContextPack;
  memory?: MemoryEngine;
  workspace?: WorkspaceService;
  provider?: ModelProvider;
  repoRoot?: string;
  dryRun?: boolean;
  /**
   * Human-approval callback for write_file. Defaults to deny (never
   * auto-publish). A `deferred` decision suspends the run as `waiting`.
   */
  writeApprover?: WriteApprover;
  /** Mandatory. Construct/createRun refuse without a valid threat boundary. */
  boundary: ThreatBoundary;
  /** Durable run journal. Defaults to `.mstrmnd/runs/` (in-memory under dry-run). */
  runStore?: RunStore;
  modelTimeoutMs?: number;
  modelMaxAttempts?: number;
  modelBackoffMs?: number;
}

export interface DispatchOptions {
  /** Abort to cancel the run at the next step boundary (or mid-step). */
  signal?: AbortSignal;
}

export class Orchestrator {
  private deps: OrchestratorDeps;
  private auditPath: string;
  private store: RunStore;

  constructor(deps: OrchestratorDeps) {
    assertBoundary(deps.boundary);
    const provider = deps.provider;
    if (!provider) {
      throw new Error("Orchestrator requires an explicitly configured model provider (no default)");
    }
    if (provider.id === "echo") assertEchoAllowed();
    this.deps = { ...deps, provider };
    const root = resolveRepoRoot(deps.repoRoot);
    this.auditPath = join(root, ".mstrmnd", "audit.jsonl");
    this.store =
      deps.runStore ??
      (deps.dryRun ? new MemoryRunStore() : new FileRunStore(join(root, ".mstrmnd", "runs")));
  }

  getBoundary(): ThreatBoundary {
    return this.deps.boundary;
  }

  createRun(agentId: string, goal: string): RunState {
    const spec = getAgentSpec(agentId);
    if (!spec) throw new Error(`unknown agent: ${agentId}`);
    assertBoundary(this.deps.boundary);
    const now = nowIso();
    return {
      runId: randomUUID(),
      status: "pending",
      executionMode: this.deps.provider?.id === "echo" ? "simulation" : "model",
      objectiveVerified: false,
      scope: this.deps.context.scope,
      doctrineRef: this.deps.context.doctrineRef,
      parentAgentId: agentId,
      goal,
      steps: [],
      createdAt: now,
      updatedAt: now,
      provenance: localProvenance("orchestrator", {
        adapter: "orchestrator",
        doctrineRef: this.deps.context.doctrineRef ?? undefined,
        producedBy: agentId,
      }),
      handoffs: [],
      boundaryId: this.deps.boundary.id,
      costAccruedUsd: 0,
      workflowId: OPERATOR_REFERENCE_WORKFLOW.id,
      workflowVersion: OPERATOR_REFERENCE_WORKFLOW.version,
      stepStates: [],
      resumeCount: 0,
    };
  }

  /** Execute a freshly created run. Suspended or interrupted runs use `resume`. */
  async dispatch(run: RunState, opts: DispatchOptions = {}): Promise<RunState> {
    assertBoundary(this.deps.boundary);
    if (run.status !== "pending" || (run.stepStates?.length ?? 0) > 0) {
      throw new Error(`run ${run.runId} already started (${run.status}); use resume`);
    }
    run.boundaryId = this.deps.boundary.id;
    run.workflowId ??= OPERATOR_REFERENCE_WORKFLOW.id;
    run.workflowVersion ??= OPERATOR_REFERENCE_WORKFLOW.version;
    return this.execute(run, opts);
  }

  /**
   * Continue a `waiting`, `pending`, or interrupted `running` run from its
   * journal. Completed steps replay their recorded output; nothing is
   * re-planned. Refuses terminal runs, a different boundary or workflow
   * version, and runs another worker currently holds.
   */
  async resume(runId: string, opts: DispatchOptions = {}): Promise<RunState> {
    assertBoundary(this.deps.boundary);
    const run = await this.store.load(runId);
    if (!run) throw new Error(`unknown run: ${runId}`);
    if (isTerminalRun(run)) {
      throw new Error(`run ${runId} is ${run.status}; only pending, waiting, or interrupted runs can resume`);
    }
    if (run.boundaryId !== this.deps.boundary.id) {
      throw new Error(
        `run ${runId} was started under boundary ${run.boundaryId ?? "none"}; refusing to resume under ${this.deps.boundary.id}`
      );
    }
    if (
      run.workflowId !== OPERATOR_REFERENCE_WORKFLOW.id ||
      run.workflowVersion !== OPERATOR_REFERENCE_WORKFLOW.version
    ) {
      throw new Error(
        `run ${runId} uses workflow ${run.workflowId ?? "legacy"}@${run.workflowVersion ?? "?"}; this host runs ${OPERATOR_REFERENCE_WORKFLOW.id}@${OPERATOR_REFERENCE_WORKFLOW.version}`
      );
    }
    run.resumeCount = (run.resumeCount ?? 0) + 1;
    await this.audit({
      kind: "run.resumed",
      summary: `Run ${runId} resumed from ${run.status}`,
      data: { runId, from: run.status, waitingOn: run.waitingOn, resumeCount: run.resumeCount },
      outcome: "success",
    });
    return this.execute(run, opts);
  }

  async getRun(runId: string): Promise<RunState | undefined> {
    return this.store.load(runId);
  }

  /**
   * Request cancellation. An idle (waiting/pending/interrupted) run is
   * cancelled immediately; a run executing elsewhere stops at its next step.
   */
  async cancel(runId: string): Promise<RunState> {
    const run = await this.store.load(runId);
    if (!run) throw new Error(`unknown run: ${runId}`);
    if (isTerminalRun(run)) return run;
    await this.store.requestCancel(runId);
    await this.audit({
      kind: "run.cancel.requested",
      summary: `Cancel requested for run ${runId}`,
      data: { runId, status: run.status },
      outcome: "cancelled",
    });

    let lease;
    try {
      lease = await this.store.acquire(runId);
    } catch (err) {
      if (err instanceof RunLockedError) return { ...run, cancelRequested: true };
      throw err;
    }
    try {
      const fresh = (await this.store.load(runId)) ?? run;
      fresh.status = "cancelled";
      fresh.cancelRequested = true;
      fresh.error = "run cancelled by operator";
      delete fresh.waitingOn;
      for (const s of fresh.stepStates ?? []) {
        if (s.status === "waiting" || s.status === "pending" || s.status === "running") {
          s.status = "cancelled";
          s.finishedAt = nowIso();
        }
      }
      this.pushStep(fresh, {
        type: "approval",
        summary: "run cancelled by operator",
        status: "error",
      });
      await this.store.save(fresh);
      return fresh;
    } finally {
      await lease.release();
    }
  }

  private async execute(run: RunState, opts: DispatchOptions): Promise<RunState> {
    const parent = getAgentSpec(run.parentAgentId);
    if (!parent) throw new Error(`unknown agent: ${run.parentAgentId}`);
    return runWorkflow(run, this.store, (ctx) => this.referenceWorkflow(ctx, run, parent), {
      signal: opts.signal,
      onSettled: (settled, outcome, error) => this.onSettled(settled, outcome, error),
    });
  }

  private onSettled(run: RunState, outcome: WorkflowOutcome, error?: unknown): void {
    if (outcome === "failed") {
      this.pushStep(run, {
        type: "model",
        summary: "run failed",
        outputSummary: error instanceof Error ? error.message : String(error),
        status: "error",
      });
    } else if (outcome === "cancelled") {
      this.pushStep(run, {
        type: "approval",
        summary: "run cancelled by operator",
        status: "error",
      });
    }
  }

  private async referenceWorkflow(
    ctx: WorkflowContext,
    run: RunState,
    parent: AgentSpec
  ): Promise<void> {
    const context = this.deps.context;

    // 1. Context snapshot. Resuming under a different doctrine pin would mix
    // governance versions inside one run, so it fails closed.
    const snapshot = await ctx.step("context", { kind: "deterministic" }, async () => ({
      doctrineRef: context.doctrineRef ?? null,
      company: context.company.name,
      operator: context.operator.displayName,
      memoryHits: context.memoryHits.length,
      workspaceRoots: context.workspaceRoots,
    }));
    if (snapshot.doctrineRef !== (context.doctrineRef ?? null)) {
      throw new NonRetryableError(
        `doctrine pin changed since this run started (${snapshot.doctrineRef ?? "unpinned"} → ${context.doctrineRef ?? "unpinned"}); start a new run`
      );
    }

    // 2. Plan. Journaled, so a resumed run executes the same plan.
    const plan = await ctx.step("plan", this.modelStepOptions(), async (h) => {
      const text = await this.completeModel(
        run,
        [
          {
            role: "system",
            content:
              "You are the MSTRMND operator agent. Reply with a JSON array of {\"tool\",\"args\"} using only allowlisted tools. Unknown tools are denied. spawn_subagent requires args.agentId.",
          },
          { role: "user", content: this.buildPlanPrompt(run, parent) },
        ],
        h
      );
      this.pushStep(run, {
        type: "model",
        summary: "parent model plan",
        outputSummary: text.slice(0, 500),
        status: "ok",
      });
      const proposed = parseProposedTools(text);
      if (proposed.length === 0) {
        this.pushStep(run, {
          type: "model",
          summary: "no parseable tool list; skipping execution",
          outputSummary: "empty or unparseable plan (echo/prose is ok)",
          status: "ok",
        });
      }
      return { proposed };
    });

    // 3. Execute under the boundary.
    for (const [index, step] of plan.proposed.entries()) {
      await this.executeProposed(ctx, run, parent, index, step.tool, step.args);
    }

    // 4. Synthesis.
    const synthesis = await ctx.step("synthesis", this.modelStepOptions(), async (h) => {
      const text = await this.completeModel(
        run,
        [
          { role: "system", content: "Summarize operator run results for the human." },
          {
            role: "user",
            content: JSON.stringify(
              {
                goal: run.goal,
                steps: run.steps.map((s) => ({
                  type: s.type,
                  summary: s.summary,
                  output: s.outputSummary,
                })),
                context: {
                  company: context.company.name,
                  operator: context.operator.displayName,
                  doctrineRef: context.doctrineRef,
                },
              },
              null,
              2
            ),
          },
        ],
        h
      );
      this.pushStep(run, {
        type: "model",
        summary: "final synthesis",
        outputSummary: text.slice(0, 1000),
        status: "ok",
      });
      return text;
    });
    run.resultSummary = synthesis.slice(0, 2000);

    // 5. Evaluation.
    run.evaluation = await ctx.step("evaluate", { kind: "evaluation" }, async () =>
      evaluateRun(run, this.deps.boundary)
    );
  }

  private modelStepOptions() {
    return {
      kind: "model" as const,
      maxAttempts: this.deps.modelMaxAttempts ?? DEFAULT_MODEL_MAX_ATTEMPTS,
      timeoutMs: this.deps.modelTimeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS,
      backoffMs: this.deps.modelBackoffMs ?? DEFAULT_MODEL_BACKOFF_MS,
    };
  }

  private buildPlanPrompt(run: RunState, agent: AgentSpec): string {
    const ctx = this.deps.context;
    return [
      `Goal: ${run.goal}`,
      `Agent: ${agent.id} (${agent.role})`,
      `Company: ${ctx.company.name} — ${ctx.company.missionSummary ?? ""}`,
      `Operator: ${ctx.operator.displayName}`,
      `Doctrine: ${ctx.doctrineRef ?? "unpinned"}`,
      `Tools: ${agent.toolsAllowlist.join(", ")}`,
      `Sub-agents: ${agent.subAgentsAllowlist?.join(", ") || "none"}`,
      spawnSubagentPlanHint(agent),
      `Memory hits: ${ctx.memoryHits.length}`,
      `Workspace roots: ${ctx.workspaceRoots.join(", ") || "none"}`,
      "Reply with a JSON array of tool/args objects only.",
    ].join("\n");
  }

  private async executeProposed(
    ctx: WorkflowContext,
    run: RunState,
    agent: AgentSpec,
    index: number,
    toolId: string,
    args: Record<string, unknown>
  ): Promise<void> {
    const stepId = `exec:${index}:${stepSlug(toolId)}`;

    if (toolId === "write_file" && agent.toolsAllowlist.includes(toolId)) {
      await this.runWrite(ctx, run, stepId, args);
      return;
    }

    await ctx.step(
      stepId,
      { kind: toolId === "spawn_subagent" ? "subagent" : "tool", input: { toolId, args } },
      async () => {
        if (toolId === "spawn_subagent") {
          await this.runSpawn(run, agent, args);
          return { toolId };
        }
        if (!agent.toolsAllowlist.includes(toolId)) {
          this.pushStep(run, {
            type: "approval",
            summary: `denied ${toolId}: not on allowlist`,
            toolId,
            status: "error",
          });
          await this.audit({
            kind: "policy.decision",
            summary: `Policy deny for ${toolId}`,
            data: { toolId, reason: "not on allowlist" },
            outcome: "denied",
          });
          return { toolId, denied: true };
        }
        await this.runTool(run, toolId, args);
        return { toolId };
      }
    );
  }

  private async runSpawn(
    run: RunState,
    agent: AgentSpec,
    args: Record<string, unknown>
  ): Promise<void> {
    const toolId = "spawn_subagent";
    const spawnDecision = evaluateBoundaryAction(this.deps.boundary, {
      toolId,
      accruedCostUsd: run.costAccruedUsd ?? 0,
    });
    await this.auditPolicy(spawnDecision, toolId);
    if (spawnDecision.outcome !== "allow") {
      this.pushStep(run, {
        type: "approval",
        summary: `denied spawn_subagent: ${spawnDecision.reason}`,
        toolId,
        status: "error",
      });
      return;
    }
    const resolved = resolveSpawnSubagentId(args, agent);
    if ("deny" in resolved) {
      this.pushStep(run, {
        type: "approval",
        summary: `denied spawn_subagent: ${resolved.deny}`,
        toolId,
        status: "error",
      });
      return;
    }
    const childId = resolved.agentId;
    if (!agent.subAgentsAllowlist?.includes(childId) || !getAgentSpec(childId)) {
      this.pushStep(run, {
        type: "approval",
        summary: `denied spawn ${childId}: not a registered allowlisted sub-agent`,
        toolId,
        agentId: childId,
        status: "error",
      });
      return;
    }
    await this.runSubAgent(run, childId, String(args.goal ?? `Scout workspace for: ${run.goal}`));
  }

  private async runSubAgent(
    parent: RunState,
    childId: string,
    goal: string
  ): Promise<void> {
    const child = getAgentSpec(childId);
    if (!child) throw new Error(`unknown sub-agent: ${childId}`);
    const handoff: SubAgentHandoff = {
      parentRunId: parent.runId,
      childAgentId: childId,
      goal,
      allowedTools: [...child.toolsAllowlist],
    };

    this.pushStep(parent, {
      type: "subagent",
      summary: `spawn ${childId}`,
      agentId: childId,
      inputSummary: goal,
      status: "ok",
    });
    await this.audit({
      kind: "agent.subagent.start",
      summary: `Sub-agent ${childId} started`,
      data: { parentRunId: parent.runId, childId, goal },
      outcome: "success",
    });

    // Sub-agent: list workspace root
    if (this.deps.workspace && child.toolsAllowlist.includes("list_workspace")) {
      const mounts = this.deps.workspace.listMounts();
      if (mounts[0]) {
        const fsDecision = evaluateBoundaryAction(this.deps.boundary, {
          toolId: "list_workspace",
          filesystem: { mountId: mounts[0].id, path: "" },
          accruedCostUsd: parent.costAccruedUsd ?? 0,
        });
        await this.auditPolicy(fsDecision, `${childId}:list_workspace`);
        if (fsDecision.outcome !== "allow") {
          this.pushStep(parent, {
            type: "approval",
            summary: `blocked ${childId}:list_workspace: ${fsDecision.reason}`,
            toolId: "list_workspace",
            agentId: childId,
            status: "error",
          });
        } else {
          const listing = await this.deps.workspace.list(mounts[0].id, "");
          handoff.result = {
            mountId: mounts[0].id,
            entries: listing.slice(0, 30).map((n) => ({
              path: n.path,
              kind: n.kind,
            })),
          };
          this.pushStep(parent, {
            type: "tool",
            summary: `${childId}: list_workspace`,
            toolId: "list_workspace",
            agentId: childId,
            outputSummary: JSON.stringify(handoff.result).slice(0, 500),
            status: "ok",
          });
        }
      }
    }

    parent.handoffs = [...(parent.handoffs ?? []), handoff];
  }

  /** Read-only tools. write_file goes through `runWrite`'s durable approval steps. */
  private async runTool(
    run: RunState,
    toolId: string,
    args: Record<string, unknown>
  ): Promise<void> {
    const mountId = String(args.mountId ?? this.deps.workspace?.listMounts()[0]?.id ?? "");
    const path = String(args.path ?? "");
    const needsFs = toolId === "list_workspace" || toolId === "read_file";
    const decision = evaluateBoundaryAction(this.deps.boundary, {
      toolId,
      filesystem: needsFs && mountId ? { mountId, path } : undefined,
      accruedCostUsd: run.costAccruedUsd ?? 0,
      estimatedCostUsd: 0,
    });
    await this.auditPolicy(decision, toolId);

    if (decision.outcome !== "allow") {
      this.pushStep(run, {
        type: "approval",
        summary: `${decision.outcome === "deny" ? "denied" : "blocked"} ${toolId}: ${decision.reason}`,
        toolId,
        status: "error",
      });
      return;
    }

    let output = "";
    if (toolId === "search_memory" && this.deps.memory) {
      const q = String(args.query ?? "");
      const limit = Number(args.limit ?? 5);
      const { memories } = this.deps.memory.search(q);
      output = JSON.stringify(
        memories.slice(0, limit).map((m) => ({
          id: m.id,
          title: m.title,
        }))
      );
    } else if (toolId === "list_workspace" && this.deps.workspace) {
      const nodes = await this.deps.workspace.list(mountId, path);
      output = JSON.stringify(nodes.slice(0, 50));
    } else if (toolId === "read_file" && this.deps.workspace) {
      const file = await this.deps.workspace.read(mountId, path);
      output = JSON.stringify({
        path: file.path,
        truncated: file.truncated,
        preview: file.content.slice(0, 500),
      });
    } else if (toolId === "get_context") {
      output = JSON.stringify({
        company: this.deps.context.company.name,
        operator: this.deps.context.operator.displayName,
        doctrineRef: this.deps.context.doctrineRef,
      });
    } else {
      output = JSON.stringify({ skipped: true, toolId });
    }

    this.pushStep(run, {
      type: "tool",
      summary: `tool ${toolId}`,
      toolId,
      inputSummary: JSON.stringify(args).slice(0, 300),
      outputSummary: output.slice(0, 800),
      status: "ok",
    });
    await this.audit({
      kind: "tool.call",
      summary: `Tool ${toolId}`,
      data: { toolId, args, preview: output.slice(0, 200) },
      outcome: "success",
    });
  }

  /**
   * write_file as three durable steps: stage (policy + draft), approve
   * (human; may suspend the run), publish (consequential; reconciled against
   * the target so a resume or retry never publishes twice).
   */
  private async runWrite(
    ctx: WorkflowContext,
    run: RunState,
    baseId: string,
    args: Record<string, unknown>
  ): Promise<void> {
    const toolId = "write_file";
    const workspace = this.deps.workspace;
    const mountId = String(args.mountId ?? "vault");
    const path = String(args.path ?? "");
    const content = String(args.content ?? "");
    const input = { mountId, path, contentSha256: sha256(content) };
    const inputSummary = JSON.stringify({ mountId, path }).slice(0, 300);

    const staged = await ctx.step<WriteStageOutput>(
      `${baseId}:stage`,
      { kind: "tool", input },
      async () => {
        const decision = evaluateBoundaryAction(this.deps.boundary, {
          toolId,
          filesystem: mountId ? { mountId, path } : undefined,
          accruedCostUsd: run.costAccruedUsd ?? 0,
          estimatedCostUsd: 0,
        });
        await this.auditPolicy(decision, toolId);
        let result: WriteStageOutput;
        if (decision.outcome === "deny") {
          result = { state: "denied", message: `denied ${toolId}: ${decision.reason}` };
        } else if (this.deps.dryRun) {
          result = { state: "dry-run", message: `dry-run: would draft ${path} (vault not written)` };
        } else if (!workspace) {
          result = { state: "blocked", message: "Write blocked by policy: no workspace attached" };
        } else {
          try {
            workspace.resolveSafe(mountId, path);
            const draft = await workspace.stageDraft(mountId, path, content);
            result = {
              state: "staged",
              draftId: draft.id,
              draftPath: draft.draftPath,
              message: `Draft staged — ${draft.id} (${draft.draftPath})`,
            };
          } catch (err) {
            result = {
              state: "blocked",
              message: `Write blocked by policy: ${err instanceof Error ? err.message : String(err)}`,
            };
          }
        }
        if (result.state !== "staged") {
          this.pushStep(run, {
            type: "approval",
            summary: result.message,
            toolId,
            inputSummary,
            outputSummary: JSON.stringify({ published: false, message: result.message }),
            status: result.state === "dry-run" ? "ok" : "error",
          });
        }
        return result;
      }
    );
    if (staged.state !== "staged" || !workspace) return;

    const draftInput = { ...input, draftId: staged.draftId };
    const approval = await ctx.step<WriteApprovalOutput>(
      `${baseId}:approve`,
      { kind: "approval", input: draftInput },
      async (h) => {
        // Approved out of band (e.g. MCP `approve_write`) while the run waited.
        if (await workspace.isDraftPublished(staged.draftId)) {
          return { approved: true, via: "external" };
        }
        const approver = this.deps.writeApprover ?? denyApprover;
        const decision = await approver({
          mountId,
          targetPath: path,
          draftPath: staged.draftPath,
          draftId: staged.draftId,
          content,
        });
        if (decision.approved) return { approved: true, via: "approver" };

        const reason = decision.reason ?? "approval withheld";
        const message = `Draft staged, awaiting approval — ${staged.draftId} (${staged.draftPath}; not published: ${reason})`;
        if (h.attempt === 1) {
          this.pushStep(run, {
            type: "approval",
            summary: message,
            toolId,
            inputSummary,
            outputSummary: JSON.stringify({
              published: false,
              draftId: staged.draftId,
              draftPath: staged.draftPath,
              message,
            }),
            status: "pending",
          });
          await this.audit({
            kind: "approval.requested",
            summary: message,
            data: { toolId, args: { mountId, path }, draftId: staged.draftId, runId: run.runId },
            outcome: "pending_approval",
          });
        }
        if (decision.deferred) h.wait(message);
        return { approved: false, reason };
      }
    );
    if (!approval.approved) return;

    const reconcile = async () =>
      (await workspace.isDraftPublished(staged.draftId))
        ? { done: true as const, output: { path, via: "reconciled" as const } }
        : { done: false as const };

    await ctx.step<{ path: string; via: "reconciled" | "published" }>(
      `${baseId}:publish`,
      { kind: "tool", consequential: true, input: draftInput, reconcile },
      async (h) => {
        const already = await reconcile();
        let publishedPath = path;
        if (!already.done) {
          publishedPath = (await workspace.publishDraft(staged.draftId)).path;
        }
        const message = `Published (approved): ${publishedPath}`;
        this.pushStep(run, {
          type: "tool",
          summary: message,
          toolId,
          inputSummary,
          outputSummary: JSON.stringify({ published: true, draftId: staged.draftId, message }),
          status: "ok",
        });
        await this.audit({
          kind: "tool.call",
          summary: message,
          data: {
            toolId,
            args: { mountId, path },
            draftId: staged.draftId,
            approvedVia: approval.via,
            idempotencyKey: h.idempotencyKey,
          },
          outcome: "success",
        });
        return { path: publishedPath, via: already.done ? "reconciled" : "published" };
      }
    );
  }

  private pushStep(
    run: RunState,
    partial: Omit<AgentStep, "id" | "at"> & { type: AgentStep["type"] }
  ): void {
    run.steps.push({
      id: randomUUID(),
      at: nowIso(),
      ...partial,
    });
    run.updatedAt = nowIso();
  }

  private async completeModel(
    run: RunState,
    messages: ModelMessage[],
    handle?: StepHandle
  ): Promise<string> {
    const provider = this.deps.provider!;
    const policy = provider.policy;
    if (!policy) throw new NonRetryableError("model provider access metadata is required");
    const decision = evaluateBoundaryAction(this.deps.boundary, {
      toolId: "model.complete",
      ...policy,
      accruedCostUsd: run.costAccruedUsd ?? 0,
    });
    await this.auditPolicy(decision, "model.complete");
    if (decision.outcome !== "allow") {
      throw new NonRetryableError(`model call denied: ${decision.reason}`);
    }
    // Reserve before sending, including failed requests. This is a conservative
    // caller-supplied allowance, not a measurement of provider billing. The
    // checkpoint makes the reservation survive a crash mid-request.
    run.costAccruedUsd = (run.costAccruedUsd ?? 0) + policy.estimatedCostUsd;
    await handle?.checkpoint();
    return provider.complete(messages);
  }

  private async auditPolicy(
    decision: PolicyDecision,
    label: string
  ): Promise<void> {
    await this.audit({
      kind: "policy.decision",
      summary: `Policy ${decision.outcome} for ${label}`,
      data: { decision, boundaryId: this.deps.boundary.id },
      policyDecisionId: decision.id,
      outcome:
        decision.outcome === "allow"
          ? "success"
          : decision.outcome === "deny"
            ? "denied"
            : "pending_approval",
    });
  }

  private async audit(
    partial: Pick<AuditEvent, "kind" | "summary"> &
      Partial<Omit<AuditEvent, "id" | "at" | "scope" | "actor" | "kind" | "summary">>
  ): Promise<void> {
    if (this.deps.dryRun) return;
    const event: AuditEvent = {
      id: randomUUID(),
      at: nowIso(),
      kind: partial.kind,
      summary: partial.summary,
      scope: this.deps.context.scope,
      actor: { type: "agent", id: "orchestrator" },
      data: partial.data,
      policyDecisionId: partial.policyDecisionId,
      outcome: partial.outcome,
    };
    const dir = join(resolveRepoRoot(this.deps.repoRoot), ".mstrmnd");
    if (!existsSync(dir)) await mkdir(dir, { recursive: true });
    await appendFile(this.auditPath, JSON.stringify(event) + "\n", "utf8");
  }
}
