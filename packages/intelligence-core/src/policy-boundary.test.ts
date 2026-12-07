import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSEQUENTIAL_ACTIONS, validatePolicyDecision } from "@mstrmnd/schemas";
import {
  assertBoundary,
  evaluateBoundaryAction,
  GATEWAY_EGRESS_HOST,
  MissingBoundaryError,
  operatorZeroBoundary,
  withGatewayEgress,
} from "./policy-boundary";

const base = operatorZeroBoundary({
  toolsAllowlist: ["search_memory", "read_file", "write_file", "web_fetch"],
  filesystemScope: [{ mountId: "vault", pathPrefix: "20-Areas" }],
  mcpAllowlist: ["mstrmnd"],
});

test("assertBoundary refuses missing or incomplete boundaries", () => {
  assert.throws(() => assertBoundary(null), MissingBoundaryError);
  assert.throws(
    () => assertBoundary({ ...base, id: "" }),
    MissingBoundaryError
  );
  assert.throws(
    () =>
      assertBoundary({
        ...base,
        costCeilingUsd: -1,
      }),
    MissingBoundaryError
  );
});

test("default Operator Zero boundary is deny-all egress and no extra credentials", () => {
  assert.equal(base.networkAllowlist.length, 0);
  assert.equal(base.credentialAllowlist.length, 0);
  assert.deepEqual(base.consequentialApprovals, [...CONSEQUENTIAL_ACTIONS]);
});

test("allows an in-scope read tool", () => {
  const decision = evaluateBoundaryAction(base, {
    toolId: "search_memory",
  });
  assert.equal(decision.outcome, "allow");
});

test("denies tools, network, credentials, filesystem, cost, and shadow MCP", () => {
  assert.equal(
    evaluateBoundaryAction(base, { toolId: "shell" }).outcome,
    "deny"
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "web_fetch",
      networkDestinations: ["evil.example"],
    }).ruleIds?.includes("network-denied"),
    true
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "search_memory",
      credentialIds: ["prod-aws"],
    }).ruleIds?.includes("credential-denied"),
    true
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "read_file",
      filesystem: { mountId: "vault", path: "00-Inbox/secret.md" },
    }).ruleIds?.includes("filesystem-denied"),
    true
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "read_file",
      filesystem: { mountId: "vault", path: "20-Areas/Business.md" },
    }).outcome,
    "allow"
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "search_memory",
      accruedCostUsd: 0.8,
      estimatedCostUsd: 0.5,
    }).ruleIds?.includes("cost-ceiling"),
    true
  );
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "search_memory",
      mcpServerId: "shadow-slack",
    }).ruleIds?.includes("mcp-denied"),
    true
  );
});

test("sibling-prefix filesystem paths are out of scope", () => {
  const decision = evaluateBoundaryAction(base, {
    toolId: "read_file",
    filesystem: { mountId: "vault", path: "20-Areas-backup/secret.md" },
  });
  assert.equal(decision.ruleIds?.includes("filesystem-denied"), true);
});

test("write-like and consequential tools require approval instead of auto-running", () => {
  const write = evaluateBoundaryAction(base, { toolId: "write_file" });
  assert.equal(write.outcome, "require-approval");
  const publish = evaluateBoundaryAction(base, {
    toolId: "content.publish",
    consequential: "content.publish",
  });
  assert.equal(publish.outcome, "deny"); // not on toolsAllowlist
});

test("every boundary decision satisfies the PolicyDecision contract", () => {
  const decisions = [
    evaluateBoundaryAction(null, { toolId: "search_memory" }),
    evaluateBoundaryAction(base, { toolId: "search_memory" }),
    evaluateBoundaryAction(base, { toolId: "write_file" }),
    evaluateBoundaryAction(base, { toolId: "unknown_tool" }),
    evaluateBoundaryAction(base, { toolId: "search_memory", mcpServerId: "shadow" }),
  ];
  for (const decision of decisions) {
    assert.deepEqual(validatePolicyDecision(decision), [], decision.outcome);
  }
});

test("missing boundary yields deny, not allow", () => {
  const decision = evaluateBoundaryAction(null, { toolId: "search_memory" });
  assert.equal(decision.outcome, "deny");
  assert.equal(decision.ruleIds?.includes("missing-boundary"), true);
});

test("filesystem boundary rejects traversal through an allowed prefix", () => {
  for (const path of ["20-Areas/../secret.md", "20-Areas/./secret.md", "20-Areas\\..\\secret.md"]) {
    assert.equal(evaluateBoundaryAction(base, {
      toolId: "read_file", filesystem: { mountId: "vault", path },
    }).outcome, "deny");
  }
});

test("non-finite ceilings and invalid cost accounting fail closed", () => {
  for (const cost of [NaN, Infinity, -Infinity]) {
    assert.throws(() => assertBoundary({ ...base, costCeilingUsd: cost }), MissingBoundaryError);
  }
  for (const cost of [NaN, Infinity, -1]) {
    assert.equal(evaluateBoundaryAction(base, { toolId: "search_memory", accruedCostUsd: cost }).outcome, "deny");
    assert.equal(evaluateBoundaryAction(base, { toolId: "search_memory", estimatedCostUsd: cost }).outcome, "deny");
  }
});

test("withGatewayEgress allows model.complete to the AI Gateway host only", () => {
  assert.equal(
    evaluateBoundaryAction(base, {
      toolId: "model.complete",
      networkDestinations: ["https://ai-gateway.vercel.sh"],
      estimatedCostUsd: 0.05,
    }).outcome,
    "deny",
  );
  const opened = withGatewayEgress(base);
  const allowed = evaluateBoundaryAction(opened, {
    toolId: "model.complete",
    networkDestinations: ["https://ai-gateway.vercel.sh"],
    estimatedCostUsd: 0.05,
  });
  assert.equal(allowed.outcome, "allow");
  assert.ok(opened.networkAllowlist.includes(GATEWAY_EGRESS_HOST));
  assert.equal(
    evaluateBoundaryAction(opened, {
      toolId: "model.complete",
      networkDestinations: ["https://api.openai.com/v1"],
      estimatedCostUsd: 0.05,
    }).outcome,
    "deny",
  );
  // idempotent, and does not invent credentials
  const again = withGatewayEgress(opened);
  assert.equal(again.networkAllowlist.filter((h) => h === GATEWAY_EGRESS_HOST).length, 1);
  assert.deepEqual(again.credentialAllowlist, base.credentialAllowlist);
});
