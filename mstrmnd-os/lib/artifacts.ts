import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool, hasDatabase, withWorkspace } from "./db";

/**
 * Artifacts: documents the agent (or the operator) creates in a chat session
 * — text, code, or sheet content — persisted in Postgres, workspace-scoped.
 *
 * Ported from the mstrmnd-chatbot template's Document table design, rebuilt
 * on core's Third-Mind Postgres store: same idea (side panel, live editing,
 * versioned updates), none of the template's schema (no Drizzle, no guest
 * users, no separate DB).
 *
 * The artifacts panel is the canvas on production code (catalog S15 / Tempo):
 * a code artifact carries an optional `sourcePath` — the real file it maps
 * to — so the panel shows where the code lives and the factory PR + review
 * flow can move around it. This slice records the path; it does not build
 * the PR flow.
 *
 * Schema ownership: this module ensures its own table idempotently (same
 * pattern as `ensureSchema` in lib/db.ts — check first, DDL only when the
 * table is missing, so the least-privilege app role never hits a CREATE
 * check on a live database). Do NOT add this table to lib/db.ts SCHEMA_SQL.
 * Follow-up: mirror the DDL in db/migrations/ (a 0002_artifacts.sql run as
 * the owner, with the mstrmnd_app grants + RLS policy keyed on
 * app.workspace_id, mirroring 0001_rls.sql) so a fresh owner-run migration
 * and this bootstrap can never drift.
 */

export type ArtifactKind = "text" | "code" | "sheet";

export const ARTIFACT_KINDS: readonly ArtifactKind[] = ["text", "code", "sheet"];

export function isArtifactKind(value: unknown): value is ArtifactKind {
  return typeof value === "string" && (ARTIFACT_KINDS as readonly string[]).includes(value);
}

export interface Artifact {
  id: string;
  workspaceId: string;
  sessionId: string;
  kind: ArtifactKind;
  title: string;
  content: string;
  /** Real file this artifact maps to (code artifacts); null otherwise. */
  sourcePath: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactInput {
  sessionId: string;
  kind: ArtifactKind;
  title: string;
  content: string;
  sourcePath?: string | null;
}

export interface ArtifactPatch {
  title?: string;
  content?: string;
  kind?: ArtifactKind;
  sourcePath?: string | null;
}

const ARTIFACTS_DDL = `
create table if not exists artifacts (
  id uuid primary key,
  workspace_id text not null,
  session_id text not null,
  kind text not null check (kind in ('text', 'code', 'sheet')),
  title text not null,
  content text not null default '',
  source_path text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists artifacts_workspace_session_idx
  on artifacts (workspace_id, session_id, updated_at desc);
`;

let artifactsSchemaReady: Promise<void> | null = null;

/** Idempotently ensure the `artifacts` table exists (runs once per process). */
export function ensureArtifactsSchema(): Promise<void> {
  if (!artifactsSchemaReady) {
    artifactsSchemaReady = (async () => {
      if (!hasDatabase()) return;
      const pool = getPool();
      const { rows } = await pool.query<{ ready: boolean }>(
        `select to_regclass('public.artifacts') is not null as ready`,
      );
      if (!rows[0]?.ready) await pool.query(ARTIFACTS_DDL);
    })().catch((err) => {
      artifactsSchemaReady = null; // allow retry on transient failure
      throw err;
    });
  }
  return artifactsSchemaReady;
}

interface ArtifactRow {
  id: string;
  workspace_id: string;
  session_id: string;
  kind: string;
  title: string;
  content: string;
  source_path: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function rowToArtifact(row: ArtifactRow): Artifact {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    sessionId: row.session_id,
    kind: row.kind as ArtifactKind,
    title: row.title,
    content: row.content,
    sourcePath: row.source_path,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const COLUMNS = "id, workspace_id, session_id, kind, title, content, source_path, version, created_at, updated_at";

/** All artifacts for one chat session, newest first. */
export async function listArtifacts(workspaceId: string, sessionId: string): Promise<Artifact[]> {
  await ensureArtifactsSchema();
  return withWorkspace(workspaceId, async (client: PoolClient) => {
    const { rows } = await client.query<ArtifactRow>(
      `select ${COLUMNS} from artifacts
        where workspace_id = $1 and session_id = $2
        order by updated_at desc`,
      [workspaceId, sessionId],
    );
    return rows.map(rowToArtifact);
  });
}

/** One artifact by id, or null. Workspace-scoped: never crosses tenants. */
export async function getArtifact(workspaceId: string, id: string): Promise<Artifact | null> {
  await ensureArtifactsSchema();
  return withWorkspace(workspaceId, async (client: PoolClient) => {
    const { rows } = await client.query<ArtifactRow>(
      `select ${COLUMNS} from artifacts where workspace_id = $1 and id = $2`,
      [workspaceId, id],
    );
    return rows[0] ? rowToArtifact(rows[0]) : null;
  });
}

export async function createArtifact(workspaceId: string, input: ArtifactInput): Promise<Artifact> {
  await ensureArtifactsSchema();
  return withWorkspace(workspaceId, async (client: PoolClient) => {
    const { rows } = await client.query<ArtifactRow>(
      `insert into artifacts (id, workspace_id, session_id, kind, title, content, source_path)
        values ($1, $2, $3, $4, $5, $6, $7)
        returning ${COLUMNS}`,
      [
        randomUUID(),
        workspaceId,
        input.sessionId,
        input.kind,
        input.title,
        input.content,
        input.sourcePath ?? null,
      ],
    );
    return rowToArtifact(rows[0]);
  });
}

/** Update an artifact; bumps `version` and refreshes `updated_at`. */
export async function updateArtifact(
  workspaceId: string,
  id: string,
  patch: ArtifactPatch,
): Promise<Artifact | null> {
  await ensureArtifactsSchema();
  return withWorkspace(workspaceId, async (client: PoolClient) => {
    const sets: string[] = ["version = version + 1", "updated_at = now()"];
    const values: unknown[] = [workspaceId, id];
    const push = (sql: string, value: unknown) => {
      values.push(value);
      sets.push(`${sql} = $${values.length}`);
    };
    if (patch.title !== undefined) push("title", patch.title);
    if (patch.content !== undefined) push("content", patch.content);
    if (patch.kind !== undefined) push("kind", patch.kind);
    if (patch.sourcePath !== undefined) push("source_path", patch.sourcePath);
    const { rows } = await client.query<ArtifactRow>(
      `update artifacts set ${sets.join(", ")}
        where workspace_id = $1 and id = $2
        returning ${COLUMNS}`,
      values,
    );
    return rows[0] ? rowToArtifact(rows[0]) : null;
  });
}

export async function deleteArtifact(workspaceId: string, id: string): Promise<boolean> {
  await ensureArtifactsSchema();
  return withWorkspace(workspaceId, async (client: PoolClient) => {
    const { rowCount } = await client.query(
      `delete from artifacts where workspace_id = $1 and id = $2`,
      [workspaceId, id],
    );
    return (rowCount ?? 0) > 0;
  });
}
