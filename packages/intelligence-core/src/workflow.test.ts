import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ContextPack, RunState } from "@mstrmnd/schemas";
import type { ModelProvider } from "./model-provider";
import { Orchestrator, OPERATOR_AGENT } from "./orchestrator";
import { WorkspaceService } from "./workspace-service";
import { OPERATOR_ZERO_SCOPE, localProvenance, nowIso } from "./operator-scope";
import { operatorZeroBoundary } from "./policy-boundary";
import {
  FileRunStore,
  MemoryRunStore,
  NonRetryableError,
  RunLockedError,
  WorkflowContext,
  runWorkflow,
} from "./workflow-engine";
import type { WriteApprover } from "./write-approval";

function fixtureContext(doctrineRef = "test-doctrine"): ContextPack {
  const scope = OPERATOR_ZERO_SCOPE;
  const provenance = localProvenance("test");
  return {
    scope,
    doctrineRef,
    operator: { id: "op", displayName: "Tester", scope, provenance },
    company: { id: "co", name: "MSTRMND", scope, provenance },
    business: { goals: [], constraints: [], activeProjects: [], activeClients: [], scope, provenance },
    identity: { values: [], interests: [], creativePatterns: [], preferences: [], scope, provenance },
    memoryHits: [],
    workspaceRoots: [],
    assembledAt: nowIso(),
  };
}

const boundary = () =>
  operatorZeroBoundary({
    toolsAllowlist: [...OPERATOR_AGENT.toolsAllowlist],
    filesystemScope: [{ mountId: "vault", pathPrefix: "" }],
  });

class CountingProvider implements ModelProvider {
  readonly id = "counting";
  readonly policy = { networkDestinations: [], credentialIds: [], estimatedCostUsd: 0 };
  calls = 0;
  constructor(private readonly replies: Array<string | Error | "hang">) {}
  async complete(): Promise<string> {
    this.calls += 1;
    const next = this.replies.shift() ?? "summary";
    if (next === "hang") return new Promise<string>(() => {});
    if (next instanceof Error) throw next;
    return next;
  }
}

const WRITE_PLAN = `[{"tool":"write_file","args":{"mountId":"vault","path":"note.md","content":"hello"}}]`;
const approveAll: WriteApprover = async () => ({ approved: true });

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "mstrmnd-wf-"));
  const vault = path.join(root, "vault");
  await mkdir(vault, { recursive: true });
  const workspace = new WorkspaceService();
  workspace.registerVaultMount(vault);
  let publishes = 0;
  const publish = workspace.publishDraft.bind(workspace);
  workspace.publishDraft = async (id: string) => {
    publishes += 1;
    return publish(id);
  };
  return {
    root,
    vault,
    workspace,
    store: new FileRunStore(path.join(root, ".mstrmnd", "runs")),
    publishes: () => publishes,
  };
}

test("reference workflow suspends at approval and resumes without re-planning or double publish", async () => {
  const f = await fixture();
  const provider = new CountingProvider([WRITE_PLAN, "summary"]);
  const base = { context: fixtureContext(), workspace: f.workspace, repoRoot: f.root, boundary: boundary() };

  const first = new Orchestrator({ ...base, provider });
  const run = await first.dispatch(first.createRun(OPERATOR_AGENT.id, "draft a note"));
  assert.equal(run.status, "waiting");
  assert.equal(run.waitingOn?.stepId, "exec:0:write_file:approve");
  assert.equal(provider.calls, 1, "only the plan ran before suspension");
  assert.equal(f.publishes(), 0);

  // A fresh orchestrator (new process) picks the run up from disk.
  const second = new Orchestrator({ ...base, provider, writeApprover: approveAll });
  const resumed = await second.resume(run.runId);
  assert.equal(resumed.status, "succeeded");
  assert.equal(resumed.resumeCount, 1);
  assert.equal(provider.calls, 2, "plan replayed from the journal; only synthesis called");
  assert.equal(f.publishes(), 1);
  assert.equal(await readFile(path.join(f.vault, "note.md"), "utf8"), "hello");
  assert.equal(resumed.evaluation?.passed, true);
  assert.deepEqual(
    resumed.stepStates?.map((s) => `${s.stepId}=${s.status}`),
    [
      "context=succeeded",
      "plan=succeeded",
      "exec:0:write_file:stage=succeeded",
      "exec:0:write_file:approve=succeeded",
      "exec:0:write_file:publish=succeeded",
      "synthesis=succeeded",
      "evaluate=succeeded",
    ]
  );
  await assert.rejects(second.resume(run.runId), /succeeded; only pending, waiting/);
});

test("out-of-band approval while waiting is reconciled instead of published again", async () => {
  const f = await fixture();
  const provider = new CountingProvider([WRITE_PLAN, "summary"]);
  const base = { context: fixtureContext(), workspace: f.workspace, repoRoot: f.root, boundary: boundary(), provider };
  const orch = new Orchestrator(base);
  const run = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "draft"));
  const draftId = (run.stepStates?.find((s) => s.stepId.endsWith(":stage"))?.output as { draftId: string }).draftId;

  await f.workspace.publishDraft(draftId); // e.g. MCP approve_write
  const resumed = await orch.resume(run.runId);
  assert.equal(resumed.status, "succeeded");
  assert.equal(f.publishes(), 1, "the workflow did not publish a second time");
  const approval = resumed.stepStates?.find((s) => s.stepId.endsWith(":approve"));
  assert.deepEqual(approval?.output, { approved: true, via: "external" });
});

test("a crash during publish is reconciled on resume, never repeated", async () => {
  const f = await fixture();
  const provider = new CountingProvider([WRITE_PLAN, "summary"]);
  const base = { context: fixtureContext(), workspace: f.workspace, repoRoot: f.root, boundary: boundary(), provider };
  const orch = new Orchestrator({ ...base, writeApprover: approveAll });
  const done = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "draft"));
  assert.equal(done.status, "succeeded");
  assert.equal(f.publishes(), 1);

  // Rewind the journal to "publish was running when the process died".
  const crashed: RunState = structuredClone(done);
  crashed.status = "running";
  crashed.stepStates = crashed.stepStates!.filter(
    (s) => !["synthesis", "evaluate"].includes(s.stepId)
  );
  const publish = crashed.stepStates.find((s) => s.stepId.endsWith(":publish"))!;
  publish.status = "running";
  delete publish.output;
  await f.store.save(crashed);

  const resumed = await orch.resume(crashed.runId);
  assert.equal(resumed.status, "succeeded");
  assert.equal(f.publishes(), 1, "reconciler saw the target already published");
  const after = resumed.stepStates?.find((s) => s.stepId.endsWith(":publish"));
  assert.deepEqual(after?.output, { path: "note.md", via: "reconciled" });
});

test("cancel stops a waiting run and it cannot be resumed", async () => {
  const f = await fixture();
  const orch = new Orchestrator({
    context: fixtureContext(),
    workspace: f.workspace,
    repoRoot: f.root,
    boundary: boundary(),
    provider: new CountingProvider([WRITE_PLAN]),
  });
  const run = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "draft"));
  assert.equal(run.status, "waiting");
  const cancelled = await orch.cancel(run.runId);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.stepStates?.find((s) => s.stepId.endsWith(":approve"))?.status, "cancelled");
  await assert.rejects(orch.resume(run.runId), /cancelled/);
  assert.equal(f.publishes(), 0);
});

test("resume refuses a run another worker holds", async () => {
  const f = await fixture();
  const orch = new Orchestrator({
    context: fixtureContext(),
    workspace: f.workspace,
    repoRoot: f.root,
    boundary: boundary(),
    provider: new CountingProvider([WRITE_PLAN]),
  });
  const run = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "draft"));
  const lease = await f.store.acquire(run.runId);
  try {
    await assert.rejects(orch.resume(run.runId), RunLockedError);
  } finally {
    await lease.release();
  }
});

test("resume under a changed doctrine pin fails closed", async () => {
  const f = await fixture();
  const common = { workspace: f.workspace, repoRoot: f.root, boundary: boundary() };
  const a = new Orchestrator({ ...common, context: fixtureContext("doctrine-v1"), provider: new CountingProvider([WRITE_PLAN]) });
  const run = await a.dispatch(a.createRun(OPERATOR_AGENT.id, "draft"));
  const b = new Orchestrator({ ...common, context: fixtureContext("doctrine-v2"), provider: new CountingProvider([]), writeApprover: approveAll });
  const resumed = await b.resume(run.runId);
  assert.equal(resumed.status, "failed");
  assert.match(resumed.error ?? "", /doctrine pin changed/);
  assert.equal(f.publishes(), 0);
});

test("transient model errors retry within the step budget", async () => {
  const provider = new CountingProvider([new Error("503 upstream"), "[]", "summary"]);
  const orch = new Orchestrator({
    context: fixtureContext(),
    provider,
    dryRun: true,
    boundary: boundary(),
    modelBackoffMs: 0,
  });
  const run = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "goal"));
  assert.equal(run.status, "succeeded");
  const plan = run.stepStates?.find((s) => s.stepId === "plan");
  assert.equal(plan?.attempt, 2);
  assert.equal(provider.calls, 3);
});

test("a hung model call times out and fails the run", async () => {
  const orch = new Orchestrator({
    context: fixtureContext(),
    provider: new CountingProvider(["hang"]),
    dryRun: true,
    boundary: boundary(),
    modelTimeoutMs: 20,
    modelMaxAttempts: 1,
  });
  const run = await orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "goal"));
  assert.equal(run.status, "failed");
  assert.match(run.error ?? "", /timed out after 20ms/);
  assert.equal(run.stepStates?.find((s) => s.stepId === "plan")?.status, "failed");
});

test("aborting the dispatch signal cancels the run at the next step", async () => {
  const controller = new AbortController();
  const orch = new Orchestrator({
    context: fixtureContext(),
    provider: new CountingProvider(["hang"]),
    dryRun: true,
    boundary: boundary(),
  });
  const pending = orch.dispatch(orch.createRun(OPERATOR_AGENT.id, "goal"), { signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  const run = await pending;
  assert.equal(run.status, "cancelled");
});

test("engine refuses to re-run an interrupted consequential step without a reconciler", async () => {
  const store = new MemoryRunStore();
  const run = { runId: "r1", stepStates: [], steps: [] } as unknown as RunState;
  let effects = 0;
  const body = (ctx: WorkflowContext) =>
    ctx.step("send", { kind: "tool", consequential: true }, async () => {
      effects += 1;
      return "sent";
    }).then(() => undefined);

  await runWorkflow(run, store, body);
  assert.equal(effects, 1);
  const crashed = (await store.load("r1"))!;
  crashed.stepStates![0]!.status = "running";
  const result = await runWorkflow(crashed, store, body);
  assert.equal(result.status, "failed");
  assert.match(result.error ?? "", /operator must verify/);
  assert.equal(effects, 1);
});

test("engine rejects replay when a journaled step's input changed", async () => {
  const store = new MemoryRunStore();
  const run = { runId: "r2", stepStates: [], steps: [] } as unknown as RunState;
  await runWorkflow(run, store, async (ctx) => {
    await ctx.step("x", { kind: "deterministic", input: 1 }, async () => 1);
    await ctx.step("gate", { kind: "approval" }, async (h) => h.wait("hold"));
  });
  const saved = (await store.load("r2"))!;
  assert.equal(saved.status, "waiting");
  const result = await runWorkflow(saved, store, async (ctx) => {
    await ctx.step("x", { kind: "deterministic", input: 2 }, async () => 2);
  });
  assert.equal(result.status, "failed");
  assert.ok(result.error?.includes("input changed"));
  assert.ok(NonRetryableError);
});
