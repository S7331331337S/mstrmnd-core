import type { RuntimeScope } from "./scope";
import type { AuditActor, AuditOutcome } from "./audit";
import {
  isIsoTimestamp,
  isNonEmptyString,
  isNonNegativeNumber,
  isPlainObject,
  validateScope,
} from "./validate";

/** Bump when a breaking change is made to the PolicyDecision wire shape. */
export const POLICY_SCHEMA_VERSION = 1 as const;

export const POLICY_OUTCOMES = ["allow", "deny", "modify", "require-approval"] as const;
export type PolicyOutcome = (typeof POLICY_OUTCOMES)[number];

/** Actions that usually require approval unless an org authorizes an exception. */
export const CONSEQUENTIAL_ACTIONS = [
  "external.communicate",
  "content.publish",
  "money.commit",
  "data.delete",
  "permission.change",
  "production.code.change",
  "contract.enter",
  "sensitive.disclose",
] as const;

export type ConsequentialAction = (typeof CONSEQUENTIAL_ACTIONS)[number];

export function isConsequentialAction(value: unknown): value is ConsequentialAction {
  return (CONSEQUENTIAL_ACTIONS as readonly unknown[]).includes(value);
}

/**
 * Input to a policy evaluator: "may this actor perform this action, here, now?"
 * Every consequential tool call produces exactly one request and one decision.
 */
export interface PolicyRequest {
  id: string;
  /** ISO-8601 timestamp */
  at: string;
  /** Stable action id, e.g. "write_file", "content.publish" */
  action: string;
  /** Explicit consequential tag; evaluators may also infer one */
  consequential?: ConsequentialAction;
  scope: RuntimeScope;
  actor: AuditActor;
  /** Action payload snapshot (redact secrets at the edge) */
  input?: Record<string, unknown>;
  /** Budget and boundary facts the evaluator may need */
  budget?: {
    accruedCostUsd?: number;
    estimatedCostUsd?: number;
    toolCallsSoFar?: number;
    retriesSoFar?: number;
  };
  boundaryId?: string;
}

/**
 * Result of evaluating whether an action may proceed.
 *
 * Invariants:
 * - `modify` carries `modifiedInput`; the caller executes that, not the original.
 * - `require-approval` blocks until an ApprovalResolution with `approved` exists.
 * - Missing or malformed decisions are treated as `deny` (fail closed).
 */
export interface PolicyDecision {
  id: string;
  /** Wire version; absent means v1 (pre-versioning records). */
  schemaVersion?: typeof POLICY_SCHEMA_VERSION;
  /** ISO-8601 timestamp */
  at: string;
  outcome: PolicyOutcome;
  /** Stable action id, e.g. "editorial.publish", "memory.delete" */
  action: string;
  scope: RuntimeScope;
  /** Why this decision was reached */
  reason: string;
  /** Policy / rule ids that contributed */
  ruleIds?: string[];
  /** PolicyRequest.id this decision answers */
  requestId?: string;
  /** Which evaluator produced the decision */
  evaluator?: { id: string; version?: string };
  consequential?: ConsequentialAction;
  /** When outcome is modify, the rewritten action payload */
  modifiedInput?: Record<string, unknown>;
  /** When outcome is require-approval, who must approve */
  approval?: {
    requiredRole?: string;
    expiresAt?: string;
    channel?: string;
  };
  /** Input snapshot used for the decision (redact secrets at the edge) */
  input?: Record<string, unknown>;
}

/** Any policy engine (threat boundary, org rules, budgets) implements this. */
export interface PolicyEvaluator {
  readonly id: string;
  readonly version?: string;
  evaluate(request: PolicyRequest): PolicyDecision | Promise<PolicyDecision>;
}

export const APPROVAL_RESOLUTIONS = ["approved", "rejected", "expired"] as const;
export type ApprovalResolutionStatus = (typeof APPROVAL_RESOLUTIONS)[number];

/** Human (or expiry) answer to a `require-approval` decision. */
export interface ApprovalResolution {
  id: string;
  decisionId: string;
  at: string;
  resolution: ApprovalResolutionStatus;
  resolvedBy: AuditActor;
  note?: string;
}

const OUTCOME_SEVERITY: Record<PolicyOutcome, number> = {
  allow: 0,
  modify: 1,
  "require-approval": 2,
  deny: 3,
};

/**
 * Combine decisions from several evaluators: the most restrictive outcome
 * wins (deny > require-approval > modify > allow). An empty list denies.
 */
export function mostRestrictiveOutcome(outcomes: readonly PolicyOutcome[]): PolicyOutcome {
  if (outcomes.length === 0) return "deny";
  return outcomes.reduce((worst, next) =>
    OUTCOME_SEVERITY[next] > OUTCOME_SEVERITY[worst] ? next : worst
  );
}

/** Audit outcome to record alongside a `policy.decision` event. */
export function policyOutcomeToAuditOutcome(outcome: PolicyOutcome): AuditOutcome {
  switch (outcome) {
    case "allow":
    case "modify":
      return "success";
    case "deny":
      return "denied";
    case "require-approval":
      return "pending_approval";
  }
}

export function validatePolicyDecision(value: unknown): string[] {
  if (!isPlainObject(value)) return ["policy decision must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.id)) errors.push("id is required");
  if (
    value.schemaVersion !== undefined &&
    value.schemaVersion !== POLICY_SCHEMA_VERSION
  ) {
    errors.push(`schemaVersion must be ${POLICY_SCHEMA_VERSION}`);
  }
  if (!isIsoTimestamp(value.at)) errors.push("at must be an ISO-8601 timestamp");
  if (!(POLICY_OUTCOMES as readonly unknown[]).includes(value.outcome)) {
    errors.push(`outcome ${String(value.outcome)} is not a known policy outcome`);
  }
  if (!isNonEmptyString(value.action)) errors.push("action is required");
  errors.push(...validateScope(value.scope));
  if (!isNonEmptyString(value.reason)) errors.push("reason is required");
  if (
    value.ruleIds !== undefined &&
    (!Array.isArray(value.ruleIds) || !value.ruleIds.every(isNonEmptyString))
  ) {
    errors.push("ruleIds must be an array of non-empty strings");
  }
  if (value.consequential !== undefined && !isConsequentialAction(value.consequential)) {
    errors.push(`consequential ${String(value.consequential)} is not a known action`);
  }
  if (value.outcome === "modify" && !isPlainObject(value.modifiedInput)) {
    errors.push("modify decisions must include modifiedInput");
  }
  if (value.outcome !== "modify" && value.modifiedInput !== undefined) {
    errors.push("modifiedInput is only valid on modify decisions");
  }
  if (value.approval !== undefined) {
    if (value.outcome !== "require-approval") {
      errors.push("approval is only valid on require-approval decisions");
    } else if (!isPlainObject(value.approval)) {
      errors.push("approval must be an object");
    } else if (
      value.approval.expiresAt !== undefined &&
      !isIsoTimestamp(value.approval.expiresAt)
    ) {
      errors.push("approval.expiresAt must be an ISO-8601 timestamp");
    }
  }
  return errors;
}

export function validatePolicyRequest(value: unknown): string[] {
  if (!isPlainObject(value)) return ["policy request must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.id)) errors.push("id is required");
  if (!isIsoTimestamp(value.at)) errors.push("at must be an ISO-8601 timestamp");
  if (!isNonEmptyString(value.action)) errors.push("action is required");
  if (value.consequential !== undefined && !isConsequentialAction(value.consequential)) {
    errors.push(`consequential ${String(value.consequential)} is not a known action`);
  }
  errors.push(...validateScope(value.scope));
  if (!isPlainObject(value.actor) || !isNonEmptyString(value.actor.id)) {
    errors.push("actor is required");
  }
  if (value.budget !== undefined) {
    if (!isPlainObject(value.budget)) {
      errors.push("budget must be an object");
    } else {
      for (const [key, n] of Object.entries(value.budget)) {
        if (n !== undefined && !isNonNegativeNumber(n)) {
          errors.push(`budget.${key} must be a non-negative number`);
        }
      }
    }
  }
  return errors;
}
