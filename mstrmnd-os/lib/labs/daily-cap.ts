import { createHash } from "node:crypto";

/**
 * Daily request cap for the Brief Extractor, with no database.
 *
 * Why not Neon: preview deployments of core share the production user
 * database, so this feature must not read, write or migrate it at all.
 *
 * What it is: two counters per UTC day, a global one and one per client (a
 * SHA-256 of the IP and the date, truncated; the IP itself is never stored or
 * logged). Each counter lives in (a) this instance's memory, which is exact
 * within an instance, and (b) the Vercel Runtime Cache, a per-region,
 * per-environment key-value store that needs no secret and is shared by the
 * region's instances. The enforced count is the larger of the two.
 *
 * Demo-grade limits, on purpose:
 * - Runtime Cache read-then-write is not atomic, so a burst of parallel
 *   requests can overshoot the cap by a few.
 * - Regions do not share a cache, and a cache entry can be evicted early (LRU),
 *   so the worst case is roughly cap x regions, and a cap can reset early.
 * - Memory counters reset on cold start.
 * - A client behind a changing IP gets a fresh per-client allowance; the
 *   global cap is what bounds spend.
 * Good enough to keep a public demo near zero cost; not a billing control.
 */

export interface CountStore {
  get(key: string): Promise<number | undefined>;
  set(key: string, value: number, ttlSeconds: number): Promise<void>;
}

export type CapResult =
  | { ok: true; remainingToday: number; dailyLimit: number }
  | { ok: false; scope: "global" | "client"; retryAfterSeconds: number; dailyLimit: number };

export type CapOptions = {
  globalLimit: number;
  clientLimit: number;
  /** Optional shared store (Runtime Cache). Omit for memory only. */
  store?: CountStore;
  now?: () => Date;
};

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const secondsToUtcMidnight = (d: Date) =>
  Math.max(60, Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime()) / 1000));

export function clientKey(ip: string, day: string): string {
  return createHash("sha256").update(`${day}|${ip}`).digest("hex").slice(0, 16);
}

export function createDailyCap(opts: CapOptions) {
  const memory = new Map<string, number>();
  const now = opts.now ?? (() => new Date());

  const read = async (key: string): Promise<number> => {
    let shared: number | undefined;
    if (opts.store) {
      try {
        shared = await opts.store.get(key);
      } catch {
        shared = undefined; // store outage: fall back to memory only
      }
    }
    return Math.max(memory.get(key) ?? 0, typeof shared === "number" ? shared : 0);
  };

  const write = async (key: string, value: number, ttl: number) => {
    memory.set(key, value);
    if (opts.store) {
      try {
        await opts.store.set(key, value, ttl);
      } catch {
        /* memory still counts */
      }
    }
  };

  return {
    async consume(ip: string): Promise<CapResult> {
      const t = now();
      const day = dayKey(t);
      for (const k of memory.keys()) if (!k.includes(`:${day}`)) memory.delete(k);
      const ttl = secondsToUtcMidnight(t) + 3600;
      const gKey = `g:${day}`;
      const cKey = `c:${day}:${clientKey(ip || "unknown", day)}`;
      const [g, c] = await Promise.all([read(gKey), read(cKey)]);
      if (g >= opts.globalLimit) {
        return { ok: false, scope: "global", retryAfterSeconds: secondsToUtcMidnight(t), dailyLimit: opts.globalLimit };
      }
      if (c >= opts.clientLimit) {
        return { ok: false, scope: "client", retryAfterSeconds: secondsToUtcMidnight(t), dailyLimit: opts.clientLimit };
      }
      await Promise.all([write(gKey, g + 1, ttl), write(cKey, c + 1, ttl)]);
      return {
        ok: true,
        remainingToday: Math.min(opts.globalLimit - (g + 1), opts.clientLimit - (c + 1)),
        dailyLimit: opts.clientLimit,
      };
    },
    /** Remaining allowance without consuming any. */
    async peek(ip: string): Promise<{ remainingToday: number; dailyLimit: number }> {
      const day = dayKey(now());
      const [g, c] = await Promise.all([read(`g:${day}`), read(`c:${day}:${clientKey(ip || "unknown", day)}`)]);
      return {
        remainingToday: Math.max(0, Math.min(opts.globalLimit - g, opts.clientLimit - c)),
        dailyLimit: opts.clientLimit,
      };
    },
  };
}

export function capLimitsFromEnv(env: Record<string, string | undefined> = process.env) {
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : d;
  };
  return { globalLimit: num(env.LABS_EXTRACT_DAILY_CAP, 40), clientLimit: num(env.LABS_EXTRACT_CLIENT_CAP, 8) };
}
