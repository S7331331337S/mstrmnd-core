import type { RuntimeScope } from "./scope";
import type { Provenance } from "./provenance";

export type RunStatus =
  | "pending"
  | "running"
  | "waiting"
  | "succeeded"
  | "failed"
  | "cancelled";

export type AgentStepType = "model" | "tool" | "subagent" | "approval";

export interface AgentSpec {
  id: string;
  role: string;
  description?: string;
  /** Tool ids this agent may invoke */
  toolsAllowlist: string[];
  /** Provider-agnostic model hint (capability tier, not vendor) */
  modelHint?: string;
  /** Agent ids this parent may spawn */
  subAgentsAllowlist?: string[];
}

export interface AgentStep {
  id: string;
  type: AgentStepType;
  at: string;
  summary: string;
  toolId?: string;
  agentId?: string;
  inputSummary?: string;
  outputSummary?: string;
  status: "ok" | "error" | "pending";
}

/**
 * Durable step kinds. `deterministic` steps are pure functions of journaled
 * inputs; `model` steps are journaled so replay never re-plans; `tool` and
 * `subagent` steps act under the ThreatBoundary; `approval` steps suspend the
 * run until a human decides; `evaluation` steps check the finished run.
 */
export type StepKind =
  | "deterministic"
  | "model"
  | "tool"
  | "subagent"
  | "approval"
  | "evaluation";

export type StepStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "waiting"
  | "skipped"
  | "cancelled";

/**
 * Journal entry for one durable step. `stepId` is stable across replays
 * (derived from the workflow position, not a random id), so a resumed run
 * finds its earlier result instead of executing the step again.
 */
export interface StepState {
  stepId: string;
  kind: StepKind;
  status: StepStatus;
  /** Attempts started so far (1-based once running). */
  attempt: number;
  maxAttempts: number;
  /** sha256(runId, stepId, input). Consequential side effects carry it. */
  idempotencyKey: string;
  /** Side effect that cannot be safely repeated (publish, send, pay…). */
  consequential: boolean;
  timeoutMs?: number;
  startedAt?: string;
  finishedAt?: string;
  /** Journaled result; replay returns this without re-running the step. */
  output?: unknown;
  error?: string;
  /** Why the step is waiting (approval steps). */
  waitReason?: string;
}

export interface RunEvaluationCheck {
  id: string;
  passed: boolean;
  detail: string;
}

export interface RunEvaluation {
  passed: boolean;
  checks: RunEvaluationCheck[];
  evaluatedAt: string;
}

export interface SubAgentHandoff {
  parentRunId: string;
  childAgentId: string;
  goal: string;
  allowedTools: string[];
  result?: unknown;
}

export interface RunState {
  runId: string;
  status: RunStatus;
  /** Whether this run used an offline scripted model rather than inference. */
  executionMode?: "simulation" | "model";
  /** Run completion is not proof that the requested goal was achieved. */
  objectiveVerified?: boolean;
  scope: RuntimeScope;
  doctrineRef: string | null;
  parentAgentId: string;
  goal: string;
  steps: AgentStep[];
  createdAt: string;
  updatedAt: string;
  error?: string;
  resultSummary?: string;
  provenance: Provenance;
  handoffs?: SubAgentHandoff[];
  /** ThreatBoundary.id attached at createRun. */
  boundaryId?: string;
  /** Accrued model/tool spend for this run (USD). */
  costAccruedUsd?: number;
  /** Durable workflow definition this run executes. */
  workflowId?: string;
  workflowVersion?: number;
  /** Step journal — the durable source of truth for resume/replay. */
  stepStates?: StepState[];
  /** Set while status is "waiting": the step that suspended the run. */
  waitingOn?: { stepId: string; reason: string };
  /** Operator asked to stop; checked before every step. */
  cancelRequested?: boolean;
  /** How many times this run has been resumed after a suspend or crash. */
  resumeCount?: number;
  /** Result of the workflow's evaluation step. */
  evaluation?: RunEvaluation;
}
