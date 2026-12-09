import { activeProviderLabel } from "@/agent/lib/model";
import { thirdMind, type Observation } from "@/agent/lib/third-mind";
import { listSessions, type ChatSessionRow } from "@/lib/chat-history";
import { hasDatabase } from "@/lib/db";
import { thirdMindClientError } from "@/lib/missing-database";
import { getCatalog } from "@/lib/models/catalog";
import { getModelHealth, type ModelHealth } from "@/lib/models/health";
import { modelChain } from "@/lib/models/select";
import { pluginsEnabled } from "@/lib/plugins/flag";

/**
 * Dashboard first slice — what the mstrmnd-os server runtime can actually
 * read right now, and what it cannot.
 *
 * Honesty rule: every section on /dashboard is either LIVE (read from this
 * server runtime on this request) or labelled NOT YET LIVE with the specific
 * unblocker. Nothing here is seeded, sampled, or demo data.
 *
 * Only env-var *presence* is ever reported (e.g. whether a Vercel token is
 * configured). No secret value is read, logged, or rendered.
 */

export interface DeploymentStatus {
  /** VERCEL_ENV: production | preview | development (null outside Vercel). */
  env: string | null;
  project: string | null;
  commitSha: string | null;
  commitRef: string | null;
  /** This deployment's generated URL host (VERCEL_URL). */
  url: string | null;
  productionUrl: string | null;
}

export interface ModelStatus {
  provider: string;
  primary: string;
  fallbacks: string[];
  /** Gateway catalog freshness: live fetch, stale cache, or built-in snapshot. */
  catalogSource: "live" | "stale" | "snapshot";
  catalogCount: number;
}

export interface MemoryStatus {
  available: boolean;
  backend: "postgres" | "file" | "unavailable";
  /** Generic, safe error message (no Postgres/RLS internals). */
  error: string | null;
  /** Most recent observations, newest first (max 5). */
  observations: Observation[];
}

export interface SessionsStatus {
  available: boolean;
  /** Generic, safe error message (no Postgres/RLS internals). */
  error: string | null;
  /** Total sessions in the workspace (rows returned, capped at the list limit). */
  count: number;
  /** Most recent sessions, newest first (max 5). */
  latest: ChatSessionRow[];
}

export interface DashboardStatus {
  deployment: DeploymentStatus;
  model: ModelStatus;
  memory: MemoryStatus;
  sessions: SessionsStatus;
  modelHealth: ModelHealth;
  /** VERCEL_TOKEN or VERCEL_ACCESS_TOKEN is set (presence only, never the value). */
  vercelTokenConfigured: boolean;
  /** MSTRMND_PLUGINS=1 — gates the Maestro MCP channel (/eve/v1/mcp). */
  pluginsOn: boolean;
}

function deploymentStatus(): DeploymentStatus {
  const env = process.env;
  return {
    env: env.VERCEL_ENV ?? null,
    project: env.VERCEL_PROJECT_NAME ?? null,
    commitSha: env.VERCEL_GIT_COMMIT_SHA ?? null,
    commitRef: env.VERCEL_GIT_COMMIT_REF ?? null,
    url: env.VERCEL_URL ?? null,
    productionUrl: env.VERCEL_PROJECT_PRODUCTION_URL ?? null,
  };
}

async function modelStatus(): Promise<ModelStatus> {
  const chain = modelChain();
  const { models, source } = await getCatalog();
  return {
    provider: activeProviderLabel(),
    primary: chain[0] ?? "unknown",
    fallbacks: chain.slice(1),
    catalogSource: source,
    catalogCount: models.length,
  };
}

async function memoryStatus(workspaceId: string): Promise<MemoryStatus> {
  try {
    const observations = await thirdMind().list(workspaceId, 5);
    return {
      available: true,
      backend: hasDatabase() ? "postgres" : "file",
      error: null,
      observations,
    };
  } catch (err) {
    return {
      available: false,
      backend: "unavailable",
      error: thirdMindClientError(err).error,
      observations: [],
    };
  }
}

async function sessionsStatus(workspaceId: string): Promise<SessionsStatus> {
  try {
    const latest = await listSessions(workspaceId, 5);
    return { available: true, error: null, count: latest.length, latest };
  } catch (err) {
    return {
      available: false,
      error: thirdMindClientError(err).error,
      count: 0,
      latest: [],
    };
  }
}

export async function getDashboardStatus(
  workspaceId: string,
): Promise<DashboardStatus> {
  const [model, memory, sessions, modelHealth] = await Promise.all([
    modelStatus(),
    memoryStatus(workspaceId),
    sessionsStatus(workspaceId),
    getModelHealth(),
  ]);
  return {
    deployment: deploymentStatus(),
    model,
    memory,
    sessions,
    modelHealth,
    vercelTokenConfigured: !!(
      process.env.VERCEL_TOKEN?.trim() ||
      process.env.VERCEL_ACCESS_TOKEN?.trim()
    ),
    pluginsOn: pluginsEnabled(),
  };
}
