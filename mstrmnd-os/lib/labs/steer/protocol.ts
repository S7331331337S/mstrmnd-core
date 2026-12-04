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
} as const;

export type MessageKind = "steer" | "queue";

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
  | { t: "step"; step: number }
  | { t: "section"; step: number; index: number; title: string; points: string[]; done: boolean; revised?: boolean }
  | { t: "text"; step: number; delta: string }
  /** Sections 0..upToIndex were written before this steer landed. */
  | { t: "stale"; steerId: string; upToIndex: number }
  /** The run is rewriting earlier sections to match the steer. */
  | { t: "revising"; indices: number[] }
  /** The server accepted a message while `step` was running. */
  | { t: "received"; id: string; kind: MessageKind; step: number }
  /** The message reached the model in `step` (streamed before that step's output). */
  | { t: "landed"; id: string; kind: MessageKind; step: number }
  | { t: "missed"; id: string; kind: MessageKind; reason: string }
  | { t: "done"; steps: number; sections: number }
  | { t: "error"; message: string };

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
