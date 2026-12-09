import { randomUUID } from "node:crypto";
import { getPool, ensureSchema, hasDatabase } from "./db";

/**
 * Early-access requests (pre-launch intake).
 *
 * Non-allowlisted visitors who try to sign up are routed here instead of
 * getting an account. Requests live in the same OS Postgres (Neon) as users,
 * in `early_access_requests` — created by `ensureSchema` (lib/db.ts) and
 * mirrored in db/migrations/0001_rls.sql. This is pre-workspace intake, so
 * rows are not scoped by `withWorkspace`; the table is exposed only through
 * the session-gated GET /api/early-access handler.
 */

export interface EarlyAccessRequest {
  id: string;
  email: string;
  status: string;
  createdAt: string;
}

/**
 * Record a request. Idempotent: a repeat email is a no-op success, so the
 * response never reveals whether an email already asked.
 */
export async function requestEarlyAccess(email: string): Promise<void> {
  if (!hasDatabase()) {
    throw new Error(
      "DATABASE_URL is not set. Connect Neon/Postgres to this Vercel project before early access requests can be stored.",
    );
  }
  await ensureSchema();
  const normalized = email.trim().toLowerCase();
  await getPool().query(
    `insert into early_access_requests (id, email, status, created_at)
     values ($1, $2, 'pending', now())
     on conflict (email) do nothing`,
    [randomUUID(), normalized],
  );
}

/** Owner read path (the route layer requires a session). Newest first. */
export async function listEarlyAccessRequests(limit = 200): Promise<EarlyAccessRequest[]> {
  if (!hasDatabase()) return [];
  await ensureSchema();
  const { rows } = await getPool().query<{
    id: string;
    email: string;
    status: string;
    created_at: Date | string;
  }>(
    `select id, email, status, created_at
       from early_access_requests
      order by created_at desc
      limit $1`,
    [limit],
  );
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    status: row.status,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  }));
}
