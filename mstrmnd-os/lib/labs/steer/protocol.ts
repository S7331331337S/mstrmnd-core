/**
 * Wire protocol shared by the /api/labs/steer route and the /labs/steer page.
 * The run streams newline-delimited JSON events (one `SteerEvent` per line).
 * Kept free of server-only imports so the client can use the types and limits.
 */

export const LIMITS = {
  briefMin: 12,
  briefMax: 400,
  messageMin: 2,
  messageMax: 280,
  /** Steers accepted per run. */
  steersPerRun: 3,
  /** Queued follow-ups accepted per run. */
  queuedPerRun: 2,
  /** Sections the agent writes before it wraps up. */
  sections: 5,
  /** Hard ceiling on sections, including ones a follow-up asks for. */
  maxSections: 7,
  /** Hard ceiling on model calls (steps) per run, including revisions. */
  maxSteps: 12,
  /** Retries of a step that missed its forced tool. */
  toolRetries: 2,
} as const;

export type MessageKind = "steer" | "queue";
export type DeliveryVia = "direct" | "relay";
export type StepPhase = "section" | "revise" | "followup" | "assumptions" | "wrapup";

export const RUN_ID = /^[a-z0-9]{8,40}$/;
export const MESSAGE_ID = /^[a-z0-9-]{6,40}$/;

export type StartBody = { action: "start"; runId: string; brief: string };
export type MessageBody = {
  action: "message";
  runId: string;
  id: string;
  seq: number;
  kind: MessageKind;
  text: string;
};

export type Section = { title: string; points: string[] };

export type SteerEvent =
  | { t: "run"; runId: string; model: string; remainingToday: number }
  | { t: "step"; step: number; phase?: StepPhase }
  | { t: "section"; step: number; index: number; title: string; points: string[]; done: boolean; revised?: boolean; discarded?: boolean }
  | { t: "text"; step: number; delta: string }
  | { t: "assumptions"; step: number; items: string[] }
  /** Sections 0..upToIndex were written before this steer landed. */
  | { t: "stale"; steerId: string; upToIndex: number }
  /** The run is rewriting earlier sections to match the steer. */
  | { t: "revising"; indices: number[] }
  /** The server accepted a message while `step` was running. */
  | { t: "received"; id: string; kind: MessageKind; step: number; via?: DeliveryVia }
  /** The message reached the model in `step` (streamed before that step's output). */
  | { t: "landed"; id: string; kind: MessageKind; step: number; via?: DeliveryVia }
  | { t: "missed"; id: string; kind: MessageKind; reason: string; via?: DeliveryVia }
  | { t: "served"; model: string }
  | { t: "done"; steps: number; sections: number; retries?: number; model?: string }
  | { t: "error"; message: string };

/** Shown when the time budget ends before wrap-up. Never treat this as a finished run. */
export const TIME_BUDGET_MESSAGE = "The run ran out of time before it could finish. Try again.";

/** Shown when the provider retries run out. The run is failed, never finished. */
export const PROVIDER_ERROR_MESSAGE = "Provider error, try again.";

export function isTimeBudgetError(message: string | null | undefined): boolean {
  return !!message && /ran out of time/i.test(message);
}

export function isProviderError(message: string | null | undefined): boolean {
  return !!message && /provider error/i.test(message);
}

/** Badge label for the run status chip. A time-budget or provider-error stop must never read "Finished". */
export function runBadgeText(status: string, error?: string | null): string {
  if (status === "starting") return "Starting";
  if (status === "running") return "Running";
  if (status === "done") return "Finished";
  if (isTimeBudgetError(error)) return "Ran out of time";
  if (isProviderError(error)) return "Provider error";
  if (status === "idle") return "";
  return "Stopped";
}

/** The gateway's served id matches the requested model (dated snapshots are the same model). */
export function sameServedModel(requested: string, served: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase();
  const a = norm(requested);
  const b = norm(served);
  if (!a || !b) return false;
  if (a === b) return true;
  if (b.startsWith(`${a}-`) || a.startsWith(`${b}-`)) return true;
  const bare = (s: string) => s.split("/").at(-1) ?? s;
  const ba = bare(a);
  const bb = bare(b);
  return ba === bb || bb.startsWith(`${ba}-`) || ba.startsWith(`${bb}-`);
}

export type ApiError = { error: string; message: string };

/** Friendly copy for why a message did not reach the run. */
export function missedReason(reason: string): string {
  switch (reason) {
    case "finished":
      return "The run finished before it could use this.";
    case "stop-condition":
      return "The run hit its step limit first.";
    case "aborted":
      return "The run was stopped.";
    case "error":
      return "The run hit an error first.";
    case "expired":
      return "This message expired before the run could use it.";
    default:
      return "The run didn't pick this up.";
  }
}

/** Normalize a section title for the no-duplicates check. */
export const normTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

/** Accept a new outline section only under the planned cap, with a unique title. */
export function acceptWrite(
  title: string,
  titles: readonly string[],
  cap = LIMITS.sections,
): { ok: true; title: string } | { ok: false; reason: "cap" | "duplicate" } {
  if (titles.length >= cap) return { ok: false, reason: "cap" };
  const key = normTitle(title);
  if (!key) return { ok: false, reason: "duplicate" };
  if (titles.some((t) => normTitle(t) === key)) return { ok: false, reason: "duplicate" };
  return { ok: true, title: title.trim() };
}

/** Only the next unwritten slot may be accepted. A retry cannot rewrite an earlier index. */
export function guardWriteIndex(index: number, acceptedCount: number): boolean {
  return Number.isInteger(index) && index === acceptedCount;
}
