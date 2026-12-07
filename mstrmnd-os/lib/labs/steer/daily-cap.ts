import { createHash } from "node:crypto";

/**
 * In-memory daily cap on agent runs, checked before any model call.
 *
 * No database: preview deployments of core share the production database,
 * so this feature never reads or writes it. Two counters per UTC day: a
 * global one and one per client (a truncated SHA-256 of the day and IP; the
 * IP itself is never stored or logged).
 *
 * Demo-grade on purpose: counters live in this instance's memory, so they
 * reset on cold start and are per instance. Good enough to keep a public
 * preview near zero cost; not a billing control.
 */

export type CapResult =
  | { ok: true; remainingToday: number; dailyLimit: number }
  | { ok: false; scope: "global" | "client"; retryAfterSeconds: number; dailyLimit: number };

export type CapOptions = { globalLimit: number; clientLimit: number; now?: () => Date };

export const DEFAULT_CAP = { globalLimit: 40, clientLimit: 20 } as const;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export function secondsToUtcMidnight(d: Date): number {
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - d.getTime()) / 1000));
}

export function clientKey(ip: string, day: string): string {
  return createHash("sha256").update(`${day}|${ip}`).digest("hex").slice(0, 16);
}

export function createDailyCap(opts: CapOptions) {
  const counts = new Map<string, number>();
  const now = opts.now ?? (() => new Date());

  const keys = (ip: string, day: string) => ({ g: `g:${day}`, c: `c:${day}:${clientKey(ip || "unknown", day)}` });
  const prune = (day: string) => {
    for (const k of counts.keys()) if (!k.includes(`:${day}`)) counts.delete(k);
  };

  return {
    consume(ip: string): CapResult {
      const t = now();
      const day = dayKey(t);
      prune(day);
      const { g, c } = keys(ip, day);
      const gv = counts.get(g) ?? 0;
      const cv = counts.get(c) ?? 0;
      if (gv >= opts.globalLimit) {
        return { ok: false, scope: "global", retryAfterSeconds: secondsToUtcMidnight(t), dailyLimit: opts.globalLimit };
      }
      if (cv >= opts.clientLimit) {
        return { ok: false, scope: "client", retryAfterSeconds: secondsToUtcMidnight(t), dailyLimit: opts.clientLimit };
      }
      counts.set(g, gv + 1);
      counts.set(c, cv + 1);
      return {
        ok: true,
        remainingToday: Math.min(opts.globalLimit - gv - 1, opts.clientLimit - cv - 1),
        dailyLimit: opts.clientLimit,
      };
    },
    peek(ip: string): { remainingToday: number; dailyLimit: number } {
      const day = dayKey(now());
      const { g, c } = keys(ip, day);
      return {
        remainingToday: Math.max(0, Math.min(opts.globalLimit - (counts.get(g) ?? 0), opts.clientLimit - (counts.get(c) ?? 0))),
        dailyLimit: opts.clientLimit,
      };
    },
  };
}

export type DailyCap = ReturnType<typeof createDailyCap>;
