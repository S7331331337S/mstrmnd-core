import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AUDIT_ACTOR_TYPES,
  AUDIT_EVENT_KINDS,
  AUDIT_OUTCOMES,
  CONSEQUENTIAL_ACTIONS,
  EVAL_SUBJECT_KINDS,
  EVAL_SUITE_KINDS,
  POLICY_OUTCOMES,
  SCORECARD_METRICS,
  TRACE_SPAN_KINDS,
  TRACE_SPAN_STATUSES,
  evaluateRegressionGate,
  isAuditEventKind,
  mostRestrictiveOutcome,
  policyOutcomeToAuditOutcome,
  summarizeEvalResults,
  validateAuditEvent,
  validateEvalDataset,
  validatePolicyDecision,
  validatePolicyRequest,
  validateScorecard,
  validateTraceSpan,
  type RegressionGate,
  type Scorecard,
} from "./index";

const scope = { organizationId: "mstrmnd", workspaceId: "operator-zero", userId: "u1" };
const at = "2026-12-07T12:00:00.000Z";

function loadSchema(name: string): any {
  return JSON.parse(
    readFileSync(new URL(`../../../docs/schemas/${name}.json`, import.meta.url), "utf8")
  );
}

test("JSON Schemas stay in sync with TypeScript enums", () => {
  const audit = loadSchema("audit-event");
  assert.deepEqual(audit.properties.kind.anyOf[0].enum, [...AUDIT_EVENT_KINDS]);
  assert.deepEqual(audit.properties.actor.properties.type.enum, [...AUDIT_ACTOR_TYPES]);
  assert.deepEqual(audit.properties.outcome.enum, [...AUDIT_OUTCOMES]);

  const policy = loadSchema("policy-decision");
  assert.deepEqual(policy.properties.outcome.enum, [...POLICY_OUTCOMES]);
  assert.deepEqual(policy.properties.consequential.enum, [...CONSEQUENTIAL_ACTIONS]);

  const span = loadSchema("trace-span");
  assert.deepEqual(span.properties.kind.enum, [...TRACE_SPAN_KINDS]);
  assert.deepEqual(span.properties.status.enum, [...TRACE_SPAN_STATUSES]);

  assert.deepEqual(loadSchema("eval-dataset").properties.suite.enum, [...EVAL_SUITE_KINDS]);

  const scorecard = loadSchema("scorecard");
  assert.deepEqual(scorecard.properties.metrics.required, [...SCORECARD_METRICS]);
  assert.deepEqual(scorecard.$defs.EvalSubject.properties.kind.enum, [...EVAL_SUBJECT_KINDS]);

  const gate = loadSchema("regression-gate");
  assert.deepEqual(gate.properties.thresholds.items.properties.metric.enum, [...SCORECARD_METRICS]);
});

test("audit events validate kind, actor, scope, and policy correlation", () => {
  const ok = {
    id: "a1",
    schemaVersion: 1,
    at,
    kind: "tool.call",
    summary: "read_file",
    scope,
    actor: { type: "agent", id: "operator" },
    outcome: "success",
  };
  assert.deepEqual(validateAuditEvent(ok), []);
  assert.deepEqual(validateAuditEvent({ ...ok, kind: "custom.hermes.sync" }), []);
  assert.ok(validateAuditEvent({ ...ok, kind: "tool.exploded" }).length > 0);
  assert.ok(validateAuditEvent({ ...ok, actor: { type: "robot", id: "x" } }).length > 0);
  assert.ok(validateAuditEvent({ ...ok, at: "yesterday" }).length > 0);
  assert.ok(validateAuditEvent({ ...ok, scope: { organizationId: "o" } }).length > 0);
  assert.ok(validateAuditEvent({ ...ok, kind: "policy.decision" }).length > 0);
  assert.deepEqual(
    validateAuditEvent({ ...ok, kind: "policy.decision", policyDecisionId: "d1" }),
    []
  );
  assert.equal(isAuditEventKind("custom."), false);
  assert.ok(validateAuditEvent(null).length > 0);
});

test("policy decisions enforce modify and approval invariants", () => {
  const allow = { id: "d1", at, outcome: "allow", action: "read_file", scope, reason: "ok" };
  assert.deepEqual(validatePolicyDecision(allow), []);
  assert.ok(validatePolicyDecision({ ...allow, outcome: "maybe" }).length > 0);
  assert.ok(validatePolicyDecision({ ...allow, outcome: "modify" }).length > 0);
  assert.deepEqual(
    validatePolicyDecision({ ...allow, outcome: "modify", modifiedInput: { path: "safe.md" } }),
    []
  );
  assert.ok(validatePolicyDecision({ ...allow, modifiedInput: {} }).length > 0);
  assert.ok(validatePolicyDecision({ ...allow, approval: { requiredRole: "owner" } }).length > 0);
  assert.deepEqual(
    validatePolicyDecision({
      ...allow,
      outcome: "require-approval",
      consequential: "content.publish",
      approval: { requiredRole: "owner", expiresAt: at },
    }),
    []
  );
  assert.ok(validatePolicyDecision({ ...allow, consequential: "launch.missiles" }).length > 0);
});

test("policy requests validate actor and budget", () => {
  const req = {
    id: "r1",
    at,
    action: "write_file",
    scope,
    actor: { type: "agent", id: "operator" },
    budget: { accruedCostUsd: 0.1, estimatedCostUsd: 0.05 },
  };
  assert.deepEqual(validatePolicyRequest(req), []);
  assert.ok(validatePolicyRequest({ ...req, budget: { accruedCostUsd: -1 } }).length > 0);
  assert.ok(validatePolicyRequest({ ...req, actor: undefined }).length > 0);
});

test("most restrictive policy outcome wins and empty denies", () => {
  assert.equal(mostRestrictiveOutcome(["allow", "modify"]), "modify");
  assert.equal(mostRestrictiveOutcome(["allow", "require-approval", "modify"]), "require-approval");
  assert.equal(mostRestrictiveOutcome(["require-approval", "deny", "allow"]), "deny");
  assert.equal(mostRestrictiveOutcome([]), "deny");
  assert.equal(policyOutcomeToAuditOutcome("require-approval"), "pending_approval");
  assert.equal(policyOutcomeToAuditOutcome("deny"), "denied");
});

test("trace spans require ordered times and an error on error status", () => {
  const span = {
    traceId: "t1",
    spanId: "s1",
    kind: "tool",
    name: "tool.read_file",
    startedAt: at,
    endedAt: "2026-12-07T12:00:01.000Z",
    durationMs: 1000,
    status: "ok",
    scope: { ...scope, runId: "run-1" },
  };
  assert.deepEqual(validateTraceSpan(span), []);
  assert.ok(validateTraceSpan({ ...span, endedAt: "2026-12-07T11:00:00.000Z" }).length > 0);
  assert.ok(validateTraceSpan({ ...span, status: "error" }).length > 0);
  assert.deepEqual(validateTraceSpan({ ...span, status: "error", error: { message: "boom" } }), []);
  assert.ok(validateTraceSpan({ ...span, parentSpanId: "s1" }).length > 0);
});

test("eval datasets reject empty and duplicate cases", () => {
  const ds = {
    id: "retrieval-core",
    version: "1",
    suite: "memory-retrieval",
    scope,
    provenance: { source: "manual", ingestedAt: at },
    cases: [{ id: "c1", input: { query: "pricing" }, expected: { ids: ["m1"] } }],
  };
  assert.deepEqual(validateEvalDataset(ds), []);
  assert.ok(validateEvalDataset({ ...ds, cases: [] }).length > 0);
  assert.ok(validateEvalDataset({ ...ds, cases: [ds.cases[0], ds.cases[0]] }).length > 0);
  assert.ok(validateEvalDataset({ ...ds, suite: "vibes" }).length > 0);
});

test("summarizeEvalResults computes rates, cost per success, and percentiles", () => {
  const { sampleSize, metrics } = summarizeEvalResults(
    [
      { caseId: "1", passed: true, score: 1, latencyMs: 100, costUsd: 0.02 },
      { caseId: "2", passed: true, score: 1, latencyMs: 200, costUsd: 0.02 },
      { caseId: "3", passed: false, score: 0.2, latencyMs: 300, costUsd: 0.02 },
      { caseId: "4", passed: true, score: 0.9, latencyMs: 400, costUsd: 0.02 },
    ],
    { interventions: 1, rollbacks: 0 }
  );
  assert.equal(sampleSize, 4);
  assert.equal(metrics.successRate, 0.75);
  assert.ok(Math.abs((metrics.costPerSuccessUsd ?? 0) - 0.08 / 3) < 1e-12);
  assert.equal(metrics.latencyP50Ms, 200);
  assert.equal(metrics.latencyP95Ms, 400);
  assert.equal(metrics.interventionRate, 0.25);
  assert.equal(metrics.rollbackRate, 0);
  assert.equal(metrics.errorRate, null);

  const empty = summarizeEvalResults([]);
  assert.equal(empty.metrics.successRate, null);
  assert.equal(empty.metrics.costPerSuccessUsd, null);
});

function scorecard(id: string, overrides: Partial<Scorecard["metrics"]>, sampleSize = 50): Scorecard {
  return {
    id,
    subject: { kind: "prompt", id: "operator-system", version: id },
    scope,
    period: { from: at, to: at },
    sampleSize,
    metrics: {
      successRate: 0.9,
      costPerSuccessUsd: 0.05,
      interventionRate: 0.1,
      latencyP50Ms: 800,
      latencyP95Ms: 2000,
      errorRate: 0.01,
      rollbackRate: 0,
      ...overrides,
    },
    doctrineRef: "abc123",
    createdAt: at,
  };
}

const gate: RegressionGate = {
  id: "prompt-gate",
  appliesTo: ["prompt", "model"],
  minSampleSize: 20,
  thresholds: [
    { metric: "successRate", maxRegression: 0.05, absolute: 0.8 },
    { metric: "costPerSuccessUsd", maxRegression: 0.2 },
    { metric: "latencyP95Ms", absolute: 5000 },
  ],
};

test("scorecards validate metric ranges and completeness", () => {
  assert.deepEqual(validateScorecard(scorecard("base", {})), []);
  assert.ok(validateScorecard(scorecard("bad", { successRate: 1.5 })).length > 0);
  const { rollbackRate: _omit, ...partial } = scorecard("x", {}).metrics;
  assert.ok(validateScorecard({ ...scorecard("x", {}), metrics: partial }).length > 0);
});

test("regression gate passes within thresholds and fails on regressions", () => {
  const baseline = scorecard("base", {});
  assert.equal(evaluateRegressionGate(gate, baseline, scorecard("same", {}), at).passed, true);

  const slower = evaluateRegressionGate(
    gate,
    baseline,
    scorecard("worse", { successRate: 0.82, costPerSuccessUsd: 0.07 }),
    at
  );
  assert.equal(slower.passed, false);
  const failed = slower.checks.filter((c) => !c.passed).map((c) => c.metric);
  assert.deepEqual(failed, ["successRate", "costPerSuccessUsd"]);

  const floor = evaluateRegressionGate(gate, scorecard("lowbase", { successRate: 0.7 }), scorecard("low", { successRate: 0.75 }), at);
  assert.equal(floor.passed, false, "absolute floor applies even when better than baseline");
});

test("regression gate fails closed on missing data, small samples, and uncovered subjects", () => {
  const baseline = scorecard("base", {});
  assert.equal(
    evaluateRegressionGate(gate, baseline, scorecard("null", { costPerSuccessUsd: null }), at).passed,
    false
  );
  assert.equal(evaluateRegressionGate(gate, baseline, scorecard("small", {}, 5), at).passed, false);
  const skill = { ...scorecard("skill", {}), subject: { kind: "skill" as const, id: "s", version: "1" } };
  assert.equal(evaluateRegressionGate(gate, baseline, skill, at).passed, false);
});
