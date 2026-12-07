import type { RuntimeScope } from "./scope";
import type { Provenance } from "./provenance";
import {
  isIsoTimestamp,
  isNonEmptyString,
  isPlainObject,
  validateScope,
} from "./validate";

/** Bump when a breaking change is made to the AuditEvent wire shape. */
export const AUDIT_SCHEMA_VERSION = 1 as const;

/**
 * Canonical audit event kinds, namespaced `<domain>.<verb>`.
 * Producers outside core use `custom.<name>` rather than inventing new roots.
 */
export const AUDIT_EVENT_KINDS = [
  "run.created",
  "run.completed",
  "run.failed",
  "run.cancelled",
  "run.resumed",
  "run.cancel.requested",
  "agent.subagent.start",
  "agent.subagent.end",
  "model.call",
  "tool.call",
  "policy.decision",
  "approval.requested",
  "approval.granted",
  "approval.rejected",
  "approval.expired",
  "workspace.write",
  "memory.write",
  "memory.delete",
  "access.revoked",
  "budget.exceeded",
  "evaluation.completed",
] as const;

export type CanonicalAuditEventKind = (typeof AUDIT_EVENT_KINDS)[number];
export type CustomAuditEventKind = `custom.${string}`;
export type AuditEventKind = CanonicalAuditEventKind | CustomAuditEventKind;

export const AUDIT_ACTOR_TYPES = ["user", "agent", "workflow", "system"] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export interface AuditActor {
  type: AuditActorType;
  id: string;
}

export const AUDIT_OUTCOMES = [
  "success",
  "failure",
  "denied",
  "pending_approval",
  "cancelled",
] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/**
 * Append-only audit record for consequential runtime activity.
 * Records are never mutated; corrections are new events that reference
 * the original via `parentEventId`.
 */
export interface AuditEvent {
  id: string;
  /** Wire version; absent means v1 (pre-versioning records). */
  schemaVersion?: typeof AUDIT_SCHEMA_VERSION;
  /** ISO-8601 timestamp */
  at: string;
  kind: AuditEventKind;
  /** Human-readable summary */
  summary: string;
  scope: RuntimeScope;
  provenance?: Provenance;
  /** Actor that caused the event */
  actor: AuditActor;
  /** Structured payload (tool name, paths, etc.). Redact secrets at the edge. */
  data?: Record<string, unknown>;
  /** Correlation with a PolicyDecision when applicable */
  policyDecisionId?: string;
  /** Correlation with a TraceSpan for failure reconstruction */
  traceId?: string;
  spanId?: string;
  /** Earlier event this one follows from (e.g. approval.granted → approval.requested) */
  parentEventId?: string;
  outcome?: AuditOutcome;
}

export function isAuditEventKind(value: unknown): value is AuditEventKind {
  if (typeof value !== "string") return false;
  if ((AUDIT_EVENT_KINDS as readonly string[]).includes(value)) return true;
  return /^custom\.[a-z0-9][a-z0-9_.-]*$/.test(value);
}

/**
 * Structural validation for audit events read from JSONL or received over a
 * transport. Returns a list of problems; empty means valid.
 */
export function validateAuditEvent(value: unknown): string[] {
  if (!isPlainObject(value)) return ["audit event must be an object"];
  const errors: string[] = [];
  if (!isNonEmptyString(value.id)) errors.push("id is required");
  if (
    value.schemaVersion !== undefined &&
    value.schemaVersion !== AUDIT_SCHEMA_VERSION
  ) {
    errors.push(`schemaVersion must be ${AUDIT_SCHEMA_VERSION}`);
  }
  if (!isIsoTimestamp(value.at)) errors.push("at must be an ISO-8601 timestamp");
  if (!isAuditEventKind(value.kind)) {
    errors.push(`kind ${String(value.kind)} is not a known or custom.* kind`);
  }
  if (!isNonEmptyString(value.summary)) errors.push("summary is required");
  errors.push(...validateScope(value.scope));
  const actor = value.actor;
  if (
    !isPlainObject(actor) ||
    !(AUDIT_ACTOR_TYPES as readonly unknown[]).includes(actor.type) ||
    !isNonEmptyString(actor.id)
  ) {
    errors.push("actor must have a known type and non-empty id");
  }
  if (value.data !== undefined && !isPlainObject(value.data)) {
    errors.push("data must be an object when present");
  }
  if (
    value.outcome !== undefined &&
    !(AUDIT_OUTCOMES as readonly unknown[]).includes(value.outcome)
  ) {
    errors.push(`outcome ${String(value.outcome)} is not a known outcome`);
  }
  if (value.kind === "policy.decision" && !isNonEmptyString(value.policyDecisionId)) {
    errors.push("policy.decision events must reference policyDecisionId");
  }
  return errors;
}
