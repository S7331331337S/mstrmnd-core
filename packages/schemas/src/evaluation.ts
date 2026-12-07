import type { RuntimeScope } from "./scope";
import type { Provenance } from "./provenance";
import {
  isIsoTimestamp,
  isNonEmptyString,
  isNonNegativeNumber,
  isPlainObject,
  isUnitInterval,
  validateScope,
} from "./validate";

export const EVALUATION_SCHEMA_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// Observability: structured traces
// ---------------------------------------------------------------------------

/** Phases a trace can span, per roadmap Phase 6. */
export const TRACE_SPAN_KINDS = [
  "retrieval",
  "model",
  "planning",
  "policy",
  "tool",
  "approval",
  "output",
  "evaluation",
] as const;
export type TraceSpanKind = (typeof TRACE_SPAN_KINDS)[number];

export const TRACE_SPAN_STATUSES = ["ok", "error", "cancelled"] as const;
export type TraceSpanStatus = (typeof TRACE_SPAN_STATUSES)[number];

/**
 * One timed unit of work. Spans reference runs through `scope.runId` and do
 * not duplicate run/step state; they exist so failures can be reconstructed.
 */
export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  kind: TraceSpanKind;
  /** Stable operation name, e.g. "memory.search", "tool.write_file" */
  name: string;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  status: TraceSpanStatus;
  scope: RuntimeScope;
  /** Provider-agnostic model hint or tool id; never a secret */
  target?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  };
  policyDecisionId?: string;
  auditEventIds?: string[];
  attributes?: Record<string, string | number | boolean>;
  error?: { code?: string; message: string };
}

// ---------------------------------------------------------------------------
// Offline evaluation datasets
// ---------------------------------------------------------------------------

export const EVAL_SUITE_KINDS = [
  "memory-retrieval",
  "tool-selection",
  "policy-compliance",
  "output-quality",
] as const;
export type EvalSuiteKind = (typeof EVAL_SUITE_KINDS)[number];

export interface EvalCase {
  id: string;
  /** Goal, query, or proposed action presented to the system under test */
  input: Record<string, unknown>;
  /**
   * Expected result. Shape depends on suite: retrieval → `{ ids: string[] }`,
   * tool-selection → `{ toolId }`, policy-compliance → `{ outcome }`,
   * output-quality → `{ rubric: string[] }`.
   */
  expected: Record<string, unknown>;
  tags?: string[];
}

export interface EvalDataset {
  id: string;
  version: string;
  schemaVersion?: typeof EVALUATION_SCHEMA_VERSION;
  suite: EvalSuiteKind;
  description?: string;
  scope: RuntimeScope;
  provenance: Provenance;
  cases: EvalCase[];
}

/** What changed and is being evaluated — the regression-gate subject. */
export const EVAL_SUBJECT_KINDS = [
  "model",
  "prompt",
  "skill",
  "connector",
  "agent",
  "workflow",
  "policy",
] as const;
export type EvalSubjectKind = (typeof EVAL_SUBJECT_KINDS)[number];

export interface EvalSubject {
  kind: EvalSubjectKind;
  id: string;
  version: string;
}

export interface EvalCaseResult {
  caseId: string;
  passed: boolean;
  /** Normalized score 0–1 */
  score: number;
  latencyMs?: number;
  costUsd?: number;
  traceId?: string;
  notes?: string;
}

export interface EvalRun {
  id: string;
  datasetId: string;
  datasetVersion: string;
  subject: EvalSubject;
  startedAt: string;
  completedAt: string;
  /** Pinned doctrine SHA, so baselines are comparable */
  doctrineRef: string | null;
  results: EvalCaseResult[];
}

// ---------------------------------------------------------------------------
// Scorecards and regression gates
// ---------------------------------------------------------------------------

/** Metric keys tracked per roadmap Phase 6. */
export const SCORECARD_METRICS = [
  "successRate",
  "costPerSuccessUsd",
  "interventionRate",
  "latencyP50Ms",
  "latencyP95Ms",
  "errorRate",
  "rollbackRate",
] as const;
export type ScorecardMetric = (typeof SCORECARD_METRICS)[number];

/** Whether a larger value is better or worse. */
export const SCORECARD_METRIC_DIRECTION: Record<ScorecardMetric, "higher" | "lower"> = {
  successRate: "higher",
  costPerSuccessUsd: "lower",
  interventionRate: "lower",
  latencyP50Ms: "lower",
  latencyP95Ms: "lower",
  errorRate: "lower",
  rollbackRate: "lower",
};

export interface BusinessKpi {
  id: string;
  label: string;
  value: number;
  unit?: string;
}

export interface Scorecard {
  id: string;
  schemaVersion?: typeof EVALUATION_SCHEMA_VERSION;
  subject: EvalSubject;
  scope: RuntimeScope;
  /** Window the metrics cover */
  period: { from: string; to: string };
  sampleSize: number;
  /** null when not measurable (e.g. cost per success with zero successes) */
  metrics: Record<ScorecardMetric, number | null>;
  kpis?: BusinessKpi[];
  /** Eval runs and/or trace ids aggregated into this scorecard */
  sources?: { evalRunIds?: string[]; traceIds?: string[] };
  doctrineRef: string | null;
  createdAt: string;
}

export interface RegressionThreshold {
  metric: ScorecardMetric;
  /** Max allowed worsening relative to baseline, as a fraction (0.05 = 5%) */
  maxRegression?: number;
  /** Absolute floor (higher-is-better) or ceiling (lower-is-better) */
  absolute?: number;
}

export interface RegressionGate {
  id: string;
  /** Subject kinds this gate guards; changes to these must pass first */
  appliesTo: EvalSubjectKind[];
  thresholds: RegressionThreshold[];
  /** Candidate must have at least this many samples */
  minSampleSize: number;
}

export interface RegressionCheck {
  metric: ScorecardMetric;
  baseline: number | null;
  candidate: number | null;
  /** Signed relative change where positive means worse */
  regression: number | null;
  passed: boolean;
  reason: string;
}

export interface RegressionGateResult {
  gateId: string;
  baselineId: string;
  candidateId: string;
  passed: boolean;
  checks: RegressionCheck[];
  at: string;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

/**
 * Derive scorecard metrics from eval case results. Intervention, rollback,
 * and error counts come from live traces/audit, so the caller supplies them;
 * a failed case is a quality miss, not a runtime error.
 */
export function summarizeEvalResults(
  results: readonly EvalCaseResult[],
  live: { interventions?: number; rollbacks?: number; errors?: number } = {}
): { sampleSize: number; metrics: Record<ScorecardMetric, number | null> } {
  const n = results.length;
  const successes = results.filter((r) => r.passed).length;
  const latencies = results
    .map((r) => r.latencyMs)
    .filter((v): v is number => isNonNegativeNumber(v))
    .sort((a, b) => a - b);
  const costs = results
    .map((r) => r.costUsd)
    .filter((v): v is number => isNonNegativeNumber(v));
  const totalCost = costs.reduce((sum, c) => sum + c, 0);
  const rate = (count: number | undefined) =>
    n === 0 || count === undefined ? null : count / n;

  return {
    sampleSize: n,
    metrics: {
      successRate: n === 0 ? null : successes / n,
      costPerSuccessUsd: successes === 0 || costs.length === 0 ? null : totalCost / successes,
      interventionRate: rate(live.interventions),
      latencyP50Ms: percentile(latencies, 0.5),
      latencyP95Ms: percentile(latencies, 0.95),
      errorRate: rate(live.errors),
      rollbackRate: rate(live.rollbacks),
    },
  };
}

/**
 * Compare a candidate scorecard against a known baseline. Fails closed:
 * an unmeasurable candidate metric with a threshold fails, as does a
 * subject the gate does not cover or an undersized sample.
 */
export function evaluateRegressionGate(
  gate: RegressionGate,
  baseline: Scorecard,
  candidate: Scorecard,
  at: string = new Date().toISOString()
): RegressionGateResult {
  const checks: RegressionCheck[] = [];
  const result = (passed: boolean): RegressionGateResult => ({
    gateId: gate.id,
    baselineId: baseline.id,
    candidateId: candidate.id,
    passed,
    checks,
    at,
  });

  if (!gate.appliesTo.includes(candidate.subject.kind)) {
    checks.push({
      metric: "successRate",
      baseline: null,
      candidate: null,
      regression: null,
      passed: false,
      reason: `gate ${gate.id} does not cover subject kind ${candidate.subject.kind}`,
    });
    return result(false);
  }
  if (candidate.sampleSize < gate.minSampleSize) {
    checks.push({
      metric: "successRate",
      baseline: baseline.metrics.successRate,
      candidate: candidate.metrics.successRate,
      regression: null,
      passed: false,
      reason: `sample size ${candidate.sampleSize} below minimum ${gate.minSampleSize}`,
    });
    return result(false);
  }

  for (const t of gate.thresholds) {
    const direction = SCORECARD_METRIC_DIRECTION[t.metric];
    const base = baseline.metrics[t.metric];
    const cand = candidate.metrics[t.metric];
    if (cand === null) {
      checks.push({
        metric: t.metric,
        baseline: base,
        candidate: cand,
        regression: null,
        passed: false,
        reason: `${t.metric} is not measurable for the candidate`,
      });
      continue;
    }

    const problems: string[] = [];
    let regression: number | null = null;
    if (base !== null) {
      const delta = direction === "higher" ? base - cand : cand - base;
      regression = base === 0 ? (delta > 0 ? Infinity : 0) : delta / Math.abs(base);
      if (t.maxRegression !== undefined && regression > t.maxRegression) {
        problems.push(
          `${t.metric} regressed ${(regression * 100).toFixed(1)}% (max ${(t.maxRegression * 100).toFixed(1)}%)`
        );
      }
    } else if (t.maxRegression !== undefined && t.absolute === undefined) {
      problems.push(`${t.metric} has no baseline to compare against`);
    }
    if (t.absolute !== undefined) {
      const breached = direction === "higher" ? cand < t.absolute : cand > t.absolute;
      if (breached) {
        problems.push(
          `${t.metric} ${cand} is ${direction === "higher" ? "below floor" : "above ceiling"} ${t.absolute}`
        );
      }
    }

    checks.push({
      metric: t.metric,
      baseline: base,
      candidate: cand,
      regression,
      passed: problems.length === 0,
      reason: problems.length === 0 ? `${t.metric} within threshold` : problems.join("; "),
    });
  }

  return result(checks.every((c) => c.passed));
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

export function validateTraceSpan(value: unknown): string[] {
  if (!isPlainObject(value)) return ["trace span must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.traceId)) errors.push("traceId is required");
  if (!isNonEmptyString(value.spanId)) errors.push("spanId is required");
  if (value.parentSpanId !== undefined && value.parentSpanId === value.spanId) {
    errors.push("parentSpanId must differ from spanId");
  }
  if (!(TRACE_SPAN_KINDS as readonly unknown[]).includes(value.kind)) {
    errors.push(`kind ${String(value.kind)} is not a known span kind`);
  }
  if (!isNonEmptyString(value.name)) errors.push("name is required");
  if (!isIsoTimestamp(value.startedAt)) errors.push("startedAt must be ISO-8601");
  if (value.endedAt !== undefined) {
    if (!isIsoTimestamp(value.endedAt)) {
      errors.push("endedAt must be ISO-8601");
    } else if (
      isIsoTimestamp(value.startedAt) &&
      Date.parse(value.endedAt) < Date.parse(value.startedAt)
    ) {
      errors.push("endedAt must not precede startedAt");
    }
  }
  if (value.durationMs !== undefined && !isNonNegativeNumber(value.durationMs)) {
    errors.push("durationMs must be a non-negative number");
  }
  if (!(TRACE_SPAN_STATUSES as readonly unknown[]).includes(value.status)) {
    errors.push(`status ${String(value.status)} is not a known span status`);
  }
  if (value.status === "error" && !isPlainObject(value.error)) {
    errors.push("error spans must include error");
  }
  errors.push(...validateScope(value.scope));
  return errors;
}

export function validateEvalDataset(value: unknown): string[] {
  if (!isPlainObject(value)) return ["eval dataset must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.id)) errors.push("id is required");
  if (!isNonEmptyString(value.version)) errors.push("version is required");
  if (!(EVAL_SUITE_KINDS as readonly unknown[]).includes(value.suite)) {
    errors.push(`suite ${String(value.suite)} is not a known suite`);
  }
  errors.push(...validateScope(value.scope));
  if (!isPlainObject(value.provenance)) errors.push("provenance is required");
  if (!Array.isArray(value.cases) || value.cases.length === 0) {
    errors.push("cases must be a non-empty array");
  } else {
    const seen = new Set<string>();
    value.cases.forEach((c, i) => {
      if (!isPlainObject(c) || !isNonEmptyString(c.id)) {
        errors.push(`cases[${i}].id is required`);
        return;
      }
      if (seen.has(c.id)) errors.push(`cases[${i}].id ${c.id} is duplicated`);
      seen.add(c.id);
      if (!isPlainObject(c.input)) errors.push(`cases[${i}].input must be an object`);
      if (!isPlainObject(c.expected)) errors.push(`cases[${i}].expected must be an object`);
    });
  }
  return errors;
}

export function validateScorecard(value: unknown): string[] {
  if (!isPlainObject(value)) return ["scorecard must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.id)) errors.push("id is required");
  const subject = value.subject;
  if (
    !isPlainObject(subject) ||
    !(EVAL_SUBJECT_KINDS as readonly unknown[]).includes(subject.kind) ||
    !isNonEmptyString(subject.id) ||
    !isNonEmptyString(subject.version)
  ) {
    errors.push("subject must have a known kind, id, and version");
  }
  errors.push(...validateScope(value.scope));
  if (
    !isPlainObject(value.period) ||
    !isIsoTimestamp(value.period.from) ||
    !isIsoTimestamp(value.period.to)
  ) {
    errors.push("period.from and period.to must be ISO-8601");
  }
  if (!Number.isInteger(value.sampleSize) || (value.sampleSize as number) < 0) {
    errors.push("sampleSize must be a non-negative integer");
  }
  if (!isPlainObject(value.metrics)) {
    errors.push("metrics is required");
  } else {
    const metrics = value.metrics;
    for (const key of SCORECARD_METRICS) {
      const m = metrics[key];
      if (m === undefined) {
        errors.push(`metrics.${key} is required (use null when unmeasurable)`);
      } else if (m !== null) {
        const isRate = key.endsWith("Rate");
        if (isRate ? !isUnitInterval(m) : !isNonNegativeNumber(m)) {
          errors.push(`metrics.${key} must be ${isRate ? "between 0 and 1" : "non-negative"}`);
        }
      }
    }
  }
  if (value.doctrineRef !== null && !isNonEmptyString(value.doctrineRef)) {
    errors.push("doctrineRef must be a string or null");
  }
  if (!isIsoTimestamp(value.createdAt)) errors.push("createdAt must be ISO-8601");
  return errors;
}
