import type { DeliveryVia, MessageKind } from "./protocol";

/**
 * How a steer reaches a run that is streaming in another request.
 *
 * 1. Direct: the run lives in this instance's memory (`localRuns`). The page
 *    sends an `x-vercel-affinity-id` header with the run id on the start and
 *    on every message, which asks Vercel to route them to the same instance.
 * 2. Relay: if the message lands on a different instance, it is parked in the
 *    Vercel Runtime Cache under the run id and sequence number, and the run
 *    polls for it. Entries live for at most RELAY_TTL_SECONDS and are deleted
 *    as soon as the run picks them up. Nothing is written to a database and
 *    nothing is logged.
 */

export type RelayMessage = { id: string; kind: MessageKind; text: string };

export type DeliverResult = "ok" | "duplicate" | "limit" | "ended";

export interface LiveRun {
  deliver(msg: RelayMessage & { seq: number; via?: DeliveryVia }): DeliverResult;
  /** Mark a message as received but not delivered (preview test hook). */
  miss(msg: RelayMessage & { seq: number; via?: DeliveryVia }, reason?: string): DeliverResult;
  /**
   * Rewrite sections written before the latest steer, in this same run.
   * Does not count against the user's steer/queue limits.
   */
  requestRevise(): "ok" | "none" | "busy" | "ended";
}

export interface Relay {
  markAlive(runId: string): Promise<void>;
  isAlive(runId: string): Promise<boolean>;
  end(runId: string): Promise<void>;
  put(runId: string, seq: number, msg: RelayMessage): Promise<void>;
  /** Takes (reads and deletes) the message with this sequence number, if any. */
  take(runId: string, seq: number): Promise<RelayMessage | null>;
}

export const RELAY_TTL_SECONDS = 120;

/** Runs streaming in this instance, by run id. */
export const localRuns = new Map<string, LiveRun>();

/** Minimal key-value surface of the Runtime Cache (and of the test double). */
export interface KeyValue {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown, options?: { ttl?: number; tags?: string[]; name?: string }): Promise<void>;
  delete(key: string): Promise<void>;
}

const isRelayMessage = (v: unknown): v is RelayMessage =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as RelayMessage).id === "string" &&
  ((v as RelayMessage).kind === "steer" || (v as RelayMessage).kind === "queue") &&
  typeof (v as RelayMessage).text === "string";

export function keyValueRelay(kv: () => KeyValue): Relay {
  const alive = (runId: string) => `run:${runId}:alive`;
  const msg = (runId: string, seq: number) => `run:${runId}:m:${seq}`;
  // `name: ""` keeps keys (and so run ids) out of cache observability.
  const opts = { ttl: RELAY_TTL_SECONDS, tags: ["labs-steer"], name: "" };
  return {
    markAlive: (runId) => kv().set(alive(runId), 1, opts),
    isAlive: async (runId) => (await kv().get(alive(runId))) === 1,
    end: (runId) => kv().delete(alive(runId)),
    put: (runId, seq, m) => kv().set(msg(runId, seq), m, opts),
    async take(runId, seq) {
      const v = await kv().get(msg(runId, seq));
      if (!isRelayMessage(v)) return null;
      await kv().delete(msg(runId, seq));
      return v;
    },
  };
}

/** In-process key-value store for tests and local development. */
export function memoryKeyValue(): KeyValue {
  const m = new Map<string, unknown>();
  return {
    get: async (k) => (m.has(k) ? m.get(k)! : null),
    set: async (k, v) => void m.set(k, v),
    delete: async (k) => void m.delete(k),
  };
}
