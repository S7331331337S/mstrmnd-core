import { getPool, hasDatabase, withWorkspace } from "@/lib/db";

/**
 * Server-side chat session store — the fix for the missing server-side
 * session list (dashboard "Maestro sessions" gap). Chat pointers used to
 * live only in per-browser localStorage; this table is the cross-browser,
 * workspace-scoped record of which Maestro sessions exist, so the dashboard
 * and the workspace monitor can list them.
 *
 * Store: Third-Mind Postgres (Neon in production), same pool as lib/db.ts.
 * NOT the chatbot template schema — one small table, workspace-scoped, with
 * an explicit workspace_id filter on every query plus the RLS GUC from
 * withWorkspace().
 *
 * Follow-up (not done here): mirror this DDL + RLS policy + grants for
 * mstrmnd_app into db/migrations/ (0001_rls.sql covers users/observations
 * only). Until that migration lands, the app role needs CREATE on a fresh
 * database, or the table created by the owner; ensureChatHistorySchema()
 * follows the ensureSchema() pattern and skips DDL entirely when the table
 * already exists.
 */

export interface ChatSessionRow {
  sessionId: string;
  title: string;
  updatedAt: string;
}

const CHAT_HISTORY_SCHEMA_SQL = `
create table if not exists chat_sessions (
  workspace_id text not null,
  session_id text not null,
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, session_id)
);

create index if not exists chat_sessions_workspace_updated_idx
  on chat_sessions (workspace_id, updated_at desc);
`;

let schemaReady: Promise<void> | null = null;

/**
 * Idempotently ensure the chat_sessions table exists (runs once per
 * process). When the table already exists we skip the DDL entirely: the
 * least-privilege app role has no CREATE on the schema, and `create table
 * if not exists` still checks that privilege.
 */
export function ensureChatHistorySchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      if (!hasDatabase()) throw new Error("DATABASE_URL is not set");
      const pool = getPool();
      const { rows } = await pool.query<{ ready: boolean }>(
        `select to_regclass('public.chat_sessions') is not null as ready`,
      );
      if (!rows[0]?.ready) await pool.query(CHAT_HISTORY_SCHEMA_SQL);
    })().catch((err) => {
      schemaReady = null; // allow retry on transient failure
      throw err;
    });
  }
  return schemaReady;
}

const MAX_SESSION_ID = 200;
const MAX_TITLE = 200;

function cleanSessionId(sessionId: string): string {
  const id = sessionId.trim();
  if (!id) throw new Error("sessionId is required");
  if (id.length > MAX_SESSION_ID) throw new Error("sessionId is too long");
  return id;
}

function cleanTitle(title: string | undefined): string {
  const t = (title ?? "").trim();
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) : t;
}

/** Newest first, workspace-scoped. An empty list is an empty list, not an error. */
export async function listSessions(
  workspaceId: string,
  limit = 20,
): Promise<ChatSessionRow[]> {
  await ensureChatHistorySchema();
  const n = Math.min(100, Math.max(1, Math.floor(limit) || 20));
  return withWorkspace(workspaceId, async (client) => {
    const { rows } = await client.query<{
      session_id: string;
      title: string;
      updated_at: Date;
    }>(
      `select session_id, title, updated_at
         from chat_sessions
        where workspace_id = $1
        order by updated_at desc
        limit $2`,
      [workspaceId, n],
    );
    return rows.map((r) => ({
      sessionId: r.session_id,
      title: r.title,
      updatedAt: r.updated_at.toISOString(),
    }));
  });
}

/**
 * Record (or refresh) one session. A title is only overwritten when a
 * non-empty one is supplied, so a resume that carries no title never
 * blanks the title set when the chat started.
 */
export async function upsertSession(
  workspaceId: string,
  sessionId: string,
  title?: string,
): Promise<ChatSessionRow> {
  await ensureChatHistorySchema();
  const id = cleanSessionId(sessionId);
  const t = cleanTitle(title);
  return withWorkspace(workspaceId, async (client) => {
    const { rows } = await client.query<{
      session_id: string;
      title: string;
      updated_at: Date;
    }>(
      `insert into chat_sessions (workspace_id, session_id, title)
       values ($1, $2, $3)
       on conflict (workspace_id, session_id) do update
         set title = case when excluded.title <> '' then excluded.title else chat_sessions.title end,
             updated_at = now()
       returning session_id, title, updated_at`,
      [workspaceId, id, t],
    );
    const row = rows[0];
    if (!row) throw new Error("chat_sessions upsert returned no row");
    return {
      sessionId: row.session_id,
      title: row.title,
      updatedAt: row.updated_at.toISOString(),
    };
  });
}
