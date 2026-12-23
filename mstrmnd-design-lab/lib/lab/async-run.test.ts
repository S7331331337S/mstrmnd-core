import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FIXTURE_EVENTS,
  applyRunEvent,
  buildRunStateAtStep,
  checkCallerAllowlist,
  createInitialRunState,
  getEffectiveAllowlist,
  selectPendingApprovals,
} from "./async-run.ts";

describe("Async Tool Run View — pure state & governance", () => {
  it("lands late background results in place without changing message order or count", () => {
    const before = buildRunStateAtStep(4, "owner", 2);
    const orderBefore = before.entries.map((e) => e.callId);
    const countBefore = before.entries.length;
    assert.equal(before.entries[0].callId, "call-01");
    assert.equal(before.entries[0].status, "running");

    const afterStep5 = buildRunStateAtStep(5, "owner", 2);
    const orderAfter = afterStep5.entries.map((e) => e.callId);

    assert.deepEqual(orderAfter, orderBefore);
    assert.equal(afterStep5.entries.length, countBefore);
    assert.equal(afterStep5.entries[0].callId, "call-01");
    assert.equal(afterStep5.entries[0].status, "completed");
    assert.equal(afterStep5.entries[0].landedAtStep, 5);
    assert.equal(afterStep5.entries[0].lateResultApplied, true);
    assert.ok(afterStep5.entries[0].result?.includes("142 SKUs"));

    // Step 7 lands price_history_pull in place at index 1 without changing count/order
    const beforeStep7 = buildRunStateAtStep(6, "owner", 2);
    const afterStep7 = buildRunStateAtStep(7, "owner", 2);
    assert.deepEqual(
      afterStep7.entries.map((e) => e.callId),
      beforeStep7.entries.map((e) => e.callId),
    );
    assert.equal(afterStep7.entries.length, beforeStep7.entries.length);
    assert.equal(afterStep7.entries[1].callId, "call-02");
    assert.equal(afterStep7.entries[1].status, "completed");
    assert.equal(afterStep7.entries[1].landedAtStep, 7);
  });

  it("is strictly idempotent when the same late result is applied twice", () => {
    const atStep5 = buildRunStateAtStep(5, "owner", 2);
    const lateEvent = FIXTURE_EVENTS[4]; // evt-5-catalog-audit-late

    // Re-applying exact same event ID is a no-op
    const reappliedSameId = applyRunEvent(atStep5, lateEvent);
    assert.strictEqual(reappliedSameId, atStep5);

    // Even a duplicate late_result event with a different event ID for the same callId cannot apply twice
    const duplicateLateEvent = {
      ...lateEvent,
      id: "evt-5-duplicate-delivery",
      step: 9,
      result: "CORRUPTED DUPLICATE RESULT",
    };
    const afterDup = applyRunEvent(atStep5, duplicateLateEvent);
    assert.strictEqual(afterDup, atStep5);
    assert.equal(afterDup.entries.length, atStep5.entries.length);
    assert.equal(afterDup.entries[0].landedAtStep, 5);
    assert.ok(afterDup.entries[0].result?.includes("142 SKUs"));
  });

  it("selectPendingApprovals returns only pending blocks and respects turnId filter", () => {
    const atStep6 = buildRunStateAtStep(6, "owner", 2);
    const allPending = selectPendingApprovals(atStep6);
    assert.equal(allPending.length, 1);
    assert.equal(allPending[0].id, "appr-4082");
    assert.equal(allPending[0].kind, "pending-approval");
    assert.equal(allPending[0].status, "pending");
    assert.equal(allPending[0].turnId, "turn-2");

    // Scoped to matching turnId
    assert.equal(selectPendingApprovals(atStep6, "turn-2").length, 1);
    // Scoped to another turnId returns empty
    assert.equal(selectPendingApprovals(atStep6, "turn-1").length, 0);

    // Non-approval blocks are ignored
    const withNote = {
      blocks: [
        ...atStep6.blocks,
        { id: "note-1", kind: "note" as const, turnId: "turn-2", step: 6, text: "info" },
      ],
    };
    assert.equal(selectPendingApprovals(withNote, "turn-2").length, 1);
  });

  it("drops resolved approvals from selectPendingApprovals", () => {
    const atStep6 = buildRunStateAtStep(6, "owner", 2);
    assert.equal(selectPendingApprovals(atStep6).length, 1);

    const atStep8 = buildRunStateAtStep(8, "owner", 2);
    assert.equal(selectPendingApprovals(atStep8).length, 0);
    const publishEntry = atStep8.entries.find((e) => e.callId === "call-05");
    assert.equal(publishEntry?.status, "completed");
  });

  it("fails closed for unknown callers and unknown tools in the allowlist", () => {
    assert.deepEqual(getEffectiveAllowlist("unknown-caller"), []);
    assert.equal(checkCallerAllowlist("unknown-caller", "catalog_audit").allowed, false);
    assert.equal(checkCallerAllowlist("owner", "drop_database").allowed, false);
    assert.equal(checkCallerAllowlist("owner", "catalog_audit", ["summarize_brief"]).allowed, false);

    // Deterministically intersects per caller
    assert.deepEqual(getEffectiveAllowlist("contractor"), ["catalog_audit", "summarize_brief"]);
    assert.equal(checkCallerAllowlist("contractor", "publish_changes").allowed, false);
    assert.equal(checkCallerAllowlist("analyst", "publish_changes").allowed, false);
    assert.equal(checkCallerAllowlist("owner", "publish_changes").allowed, true);
  });

  it("deterministically changes refused calls when switching caller", () => {
    const ownerEnd = buildRunStateAtStep(8, "owner", 2);
    const analystEnd = buildRunStateAtStep(8, "analyst", 2);
    const contractorEnd = buildRunStateAtStep(8, "contractor", 2);

    assert.deepEqual(
      ownerEnd.entries.filter((e) => e.status === "refused").map((e) => e.tool),
      [],
    );
    assert.deepEqual(
      analystEnd.entries.filter((e) => e.status === "refused").map((e) => e.tool),
      ["publish_changes"],
    );
    assert.deepEqual(
      contractorEnd.entries.filter((e) => e.status === "refused").map((e) => e.tool),
      ["price_history_pull", "draft_reply", "publish_changes"],
    );
    // Refused publish_changes never enters pending approvals
    assert.equal(selectPendingApprovals(buildRunStateAtStep(6, "contractor", 2)).length, 0);
  });

  it("enforces toolCallConcurrency by queueing excess calls and draining when a slot frees", () => {
    // At concurrency = 2: steps 1 & 2 fill both slots, steps 3 & 4 queue
    const atStep4 = buildRunStateAtStep(4, "owner", 2);
    assert.equal(atStep4.activeRunningCount, 2);
    assert.equal(atStep4.queuedCount, 2);
    assert.equal(atStep4.entries[2].status, "queued");
    assert.equal(atStep4.entries[3].status, "queued");

    // Step 5 frees 1 slot when catalog_audit lands -> queued foreground calls drain and complete
    const atStep5 = buildRunStateAtStep(5, "owner", 2);
    assert.equal(atStep5.activeRunningCount, 1);
    assert.equal(atStep5.queuedCount, 0);
    assert.equal(atStep5.entries[2].status, "completed");
    assert.equal(atStep5.entries[3].status, "completed");

    // At concurrency = 1: even step 2 (price_history_pull) queues behind catalog_audit
    const atStep2Strict = buildRunStateAtStep(2, "owner", 1);
    assert.equal(atStep2Strict.activeRunningCount, 1);
    assert.equal(atStep2Strict.queuedCount, 1);
    assert.equal(atStep2Strict.entries[1].status, "queued");
  });

  it("starts clean at step 0 with zero running or queued calls", () => {
    const initial = createInitialRunState("owner", 2);
    assert.equal(initial.currentStep, 0);
    assert.equal(initial.entries.length, 0);
    assert.equal(initial.activeRunningCount, 0);
    assert.equal(initial.queuedCount, 0);
  });
});
