import { createHash } from "node:crypto";
import { getPool, hasDatabase } from "./db";

/**
 * Sign-in rate limiting (salvage priority #4 — pattern only, from the
 * chatbot template's lib/ratelimit.ts + entitlements.ts; no template code).
 *
 * Two keys are limited independently: the client IP and the attempted
 * account. A burst of failed sign-ins ages out on its own when its window
 * expires — there is NEVER a permanent lockout.
 *
 * Backend: Postgres (`auth_rate_limits`) when a database is configured,
 * otherwise an in-memory Map. The in-memory backend is per-instance, so on
 * Vercel each serverless instance keeps its own counters — a known
 * limitation; the dashboard should label whichever backend is in use
 * (see `getRateLimitBackend()`).
 *
 * FOLLOW-UP (do not do here): mirror `auth_rate_limits` in
 * `db/migrations/` so the table is created by migrations, not only by the
 * idempotent `ensureRateLimitSchema()` below. `lib/db.ts` SCHEMA_SQL was
 * deliberately left untouched.
 */

export interface RateLimitPolicy {
  /** Max attempts allowed inside one window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Attempts left in the current window (0 when blocked). */
  remaining: number;
  /** When the current window ends and the counter resets. */
  resetAt: Date;
  backend: RateLimitBackend;
}

export type RateLimitBackend = "postgres" | "memory";

/**
 * POLICY — Mstrmnd sign-in limits. These numbers are policy, not magic
 * numbers: 5 failed attempts per account per 15 minutes stops credential
 * stuffing against one account without punishing a real user who mistypes;
 * 20 attempts per IP per 15 minutes stops a single source hammering many
 * accounts. Change them here (and in the 429 copy) if the policy changes.
 */
export const SIGNIN_ACCOUNT_POLICY: RateLimitPolicy = {
  limit: 5,
  windowMs: 15 * 60_000,
};
export const SIGNIN_IP_POLICY: RateLimitPolicy = {
  limit: 20,
  windowMs: 15 * 60_000,
};

const RATE_LIMIT_SCHEMA_SQL = `
create table if not exists auth_rate_limits (
  key text primary key,
  attempts int not null default 0,
  window_start timestamptz not null default now()
);
`;

/** Which backend is actually serving rate limits in this process. */
export function getRateLimitBackend(): RateLimitBackend {
  return hasDatabase() && !postgresUnavailable ? "postgres" : "memory";
}

// Set when the Postgres path fails at runtime (e.g. DDL denied for the
// least-privilege app role); the limiter falls back to memory rather than
// failing sign-in outright. Matches the fail-open stance of lib/bot-guard.ts.
let postgresUnavailable = false;

let schemaReady: Promise<void> | null = null;

/**
 * Idempotently ensure `auth_rate_limits` exists. Own DDL — `lib/db.ts`
 * SCHEMA_SQL and `db/migrations/` are not touched (see header note).
 * Follows the `ensureSchema()` pattern: skip DDL entirely when the table
 * already exists, so the least-privilege app role (no CREATE) is fine.
 */
export function ensureRateLimitSchema(): Promise<void> {
  if (!hasDatabase()) return Promise.resolve();
  if (!schemaReady) {
    schemaReady = (async () => {
      const pool = getPool();
      const { rows } = await pool.query<{ ready: boolean }>(
        `select to_regclass('public.auth_rate_limits') is not null as ready`,
      );
      if (!rows[0]?.ready) await pool.query(RATE_LIMIT_SCHEMA_SQL);
    })().catch((err) => {
      schemaReady = null; // allow retry on transient failure
      throw err;
    });
  }
  return schemaReady;
}

// ---------------------------------------------------------------------------
// In-memory backend (no DATABASE_URL, or Postgres unavailable at runtime)
// ---------------------------------------------------------------------------

interface MemoryEntry {
  attempts: number;
  windowStart: number;
}

const memoryStore = new Map<string, MemoryEntry>();

function memoryCheck(key: string, policy: RateLimitPolicy, now: number): RateLimitResult {
  const entry = memoryStore.get(key);
  if (!entry || now - entry.windowStart >= policy.windowMs) {
    return {
      allowed: true,
      remaining: policy.limit,
      resetAt: new Date(now + policy.windowMs),
      backend: "memory",
    };
  }
  const allowed = entry.attempts < policy.limit;
  return {
    allowed,
    remaining: Math.max(0, policy.limit - entry.attempts),
    resetAt: new Date(entry.windowStart + policy.windowMs),
    backend: "memory",
  };
}

function memoryRecord(key: string, policy: RateLimitPolicy, now: number): RateLimitResult {
  const entry = memoryStore.get(key);
  if (!entry || now - entry.windowStart >= policy.windowMs) {
    memoryStore.set(key, { attempts: 1, windowStart: now });
    return {
      allowed: true,
      remaining: policy.limit - 1,
      resetAt: new Date(now + policy.windowMs),
      backend: "memory",
    };
  }
  entry.attempts += 1;
  const allowed = entry.attempts <= policy.limit;
  return {
    allowed,
    remaining: Math.max(0, policy.limit - entry.attempts),
    resetAt: new Date(entry.windowStart + policy.windowMs),
    backend: "memory",
  };
}

// ---------------------------------------------------------------------------
// Postgres backend — sliding window, one atomic upsert per attempt
// ---------------------------------------------------------------------------

async function postgresCheck(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitResult> {
  const now = Date.now();
  const { rows } = await getPool().query<{ attempts: number; window_start: Date }>(
    `select attempts, window_start from auth_rate_limits where key = $1`,
    [key],
  );
  const row = rows[0];
  if (!row || now - new Date(row.window_start).getTime() >= policy.windowMs) {
    return {
      allowed: true,
      remaining: policy.limit,
      resetAt: new Date(now + policy.windowMs),
      backend: "postgres",
    };
  }
  const windowStart = new Date(row.window_start).getTime();
  return {
    allowed: row.attempts < policy.limit,
    remaining: Math.max(0, policy.limit - row.attempts),
    resetAt: new Date(windowStart + policy.windowMs),
    backend: "postgres",
  };
}

async function postgresRecord(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitResult> {
  const now = Date.now();
  const cutoff = new Date(now - policy.windowMs);
  // Expired window restarts at 1 attempt; live window increments.
  // Expired rows are pruned opportunistically (1% of calls) so the table
  // does not grow forever; a missed prune is harmless.
  const { rows } = await getPool().query<{ attempts: number; window_start: Date }>(
    `insert into auth_rate_limits (key, attempts, window_start)
     values ($1, 1, now())
     on conflict (key) do update set
       attempts = case when auth_rate_limits.window_start <= $2 then 1
                       else auth_rate_limits.attempts + 1 end,
       window_start = case when auth_rate_limits.window_start <= $2 then now()
                           else auth_rate_limits.window_start end
     returning attempts, window_start`,
    [key, cutoff],
  );
  const row = rows[0];
  if (!row) throw new Error("auth_rate_limits upsert returned no row");
  const windowStart = new Date(row.window_start).getTime();
  if (Math.random() < 0.01) {
    void getPool()
      .query(`delete from auth_rate_limits where window_start <= $1`, [cutoff])
      .catch(() => undefined);
  }
  return {
    allowed: row.attempts <= policy.limit,
    remaining: Math.max(0, policy.limit - row.attempts),
    resetAt: new Date(windowStart + policy.windowMs),
    backend: "postgres",
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Read the current state for `key` without recording an attempt. Use this
 * before authenticating: a request over the limit is rejected without
 * spending (or revealing) an authentication attempt.
 */
export async function checkRateLimit(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitResult> {
  if (getRateLimitBackend() === "memory") return memoryCheck(key, policy, Date.now());
  try {
    await ensureRateLimitSchema();
    return await postgresCheck(key, policy);
  } catch (err) {
    postgresUnavailable = true;
    console.warn(
      "[ratelimit] postgres unavailable, using in-memory fallback",
      err instanceof Error ? err.message : err,
    );
    return memoryCheck(key, policy, Date.now());
  }
}

/**
 * Record one (failed) attempt for `key` and return the updated state.
 * Only failures are recorded — a successful sign-in never consumes budget.
 */
export async function recordAttempt(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitResult> {
  if (getRateLimitBackend() === "memory") return memoryRecord(key, policy, Date.now());
  try {
    await ensureRateLimitSchema();
    return await postgresRecord(key, policy);
  } catch (err) {
    postgresUnavailable = true;
    console.warn(
      "[ratelimit] postgres unavailable, using in-memory fallback",
      err instanceof Error ? err.message : err,
    );
    return memoryRecord(key, policy, Date.now());
  }
}

/**
 * Record one attempt and return whether the key is still within its limit.
 * Convenience wrapper over `recordAttempt` for callers that count every
 * attempt (not sign-in, where only failures count).
 */
export async function consume(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitResult> {
  return recordAttempt(key, policy);
}

/** Rate-limit key for a client IP. */
export function ipRateLimitKey(ip: string): string {
  return `signin:ip:${ip.trim() || "unknown"}`;
}

/** Rate-limit key for an attempted account. The email is hashed so the
 *  table never stores a plaintext address. */
export function accountRateLimitKey(email: string): string {
  const normalized = email.trim().toLowerCase();
  const digest = createHash("sha256").update(`mstrmnd-signin:${normalized}`).digest("hex");
  return `signin:account:${digest}`;
}
