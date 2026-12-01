import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";

/**
 * Per-workspace plugin registry on Vercel Blob (private store), so the
 * feature needs no database migration. One JSON document per workspace plus
 * a small index per agent key. Secrets inside are AES-GCM ciphertexts
 * (crypto.ts); plaintext tokens are never written. Local dev without Blob
 * uses the disk under MSTRMND_HOME, like attachments.
 */

export interface McpTool {
  name: string;
  description?: string;
  readOnly?: boolean;
  destructive?: boolean;
}

export interface Connection {
  id: string;
  /** Catalog id, or "custom". */
  catalogId: string;
  kind: "mcp" | "grok-bot";
  name: string;
  /** MCP endpoint, or the Grok Bot routine webhook URL. */
  url: string;
  auth: "none" | "bearer" | "connect";
  /** AES-GCM ciphertext of the bearer token / webhook key. */
  secret?: string;
  /** Last 4 chars of the token, for display. */
  secretHint?: string;
  /** sha256 of the Grok Bot reply secret (the Bot authenticates its callback with it). */
  replySecretHash?: string;
  connector?: string;
  approval: "always" | "once" | "never";
  enabled: boolean;
  status: "ok" | "error" | "auth-required" | "unchecked";
  statusDetail?: string;
  tools: McpTool[];
  createdAt: string;
  checkedAt?: string;
}

export interface AgentKey {
  id: string;
  label: string;
  client: string;
  hint: string;
  createdAt: string;
}

export interface Registry {
  v: 1;
  connections: Connection[];
  agentKeys: AgentKey[];
}

export interface KeyIndex {
  workspaceId: string;
  userId: string;
  email: string;
  name: string;
  hash: string;
}

export interface BotJob {
  id: string;
  connectionId: string;
  message: string;
  status: "sent" | "replied" | "failed";
  reply?: string;
  createdAt: string;
  repliedAt?: string;
}

type Env = Record<string, string | undefined>;

export function workspaceKey(workspaceId: string): string {
  return createHash("sha256").update(`mstrmnd-plg:${workspaceId}`).digest("hex").slice(0, 32);
}

export function storeBackend(env: Env = process.env): "blob" | "disk" | "none" {
  if (env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID) return "blob";
  return env.VERCEL_ENV === "production" || env.VERCEL === "1" ? "none" : "disk";
}

function diskRoot(): string {
  return path.join(process.env.MSTRMND_HOME ?? path.join(process.cwd(), ".mstrmnd"), "plugins");
}

async function readJson<T>(pathname: string): Promise<T | null> {
  const backend = storeBackend();
  if (backend === "none") throw new Error("Plugin storage is not configured.");
  if (backend === "blob") {
    const res = await get(pathname, { access: "private", useCache: false }).catch((err: unknown) => {
      if (err instanceof Error && /not.?found/i.test(err.message)) return null;
      throw err;
    });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    return JSON.parse(await new Response(res.stream).text()) as T;
  }
  try {
    return JSON.parse(await readFile(path.join(diskRoot(), pathname), "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(pathname: string, value: unknown): Promise<void> {
  const backend = storeBackend();
  if (backend === "none") throw new Error("Plugin storage is not configured.");
  const body = JSON.stringify(value);
  if (backend === "blob") {
    await put(pathname, body, {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return;
  }
  const file = path.join(diskRoot(), pathname);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body, { mode: 0o600 });
}

async function removeJson(pathname: string): Promise<void> {
  const backend = storeBackend();
  if (backend === "blob") return del(pathname);
  if (backend === "disk") await rm(path.join(diskRoot(), pathname), { force: true });
}

const registryPathByKey = (wsKey: string) => `plg/${wsKey.replace(/[^a-f0-9]/g, "")}/registry.json`;
const registryPath = (ws: string) => registryPathByKey(workspaceKey(ws));
const keyPath = (keyId: string) => `plg/keys/${keyId.replace(/[^a-zA-Z0-9_-]/g, "")}.json`;
const jobPathByKey = (wsKey: string, jobId: string) =>
  `plg/${wsKey.replace(/[^a-f0-9]/g, "")}/jobs/${jobId.replace(/[^a-zA-Z0-9-]/g, "")}.json`;

export async function loadRegistry(workspaceId: string): Promise<Registry> {
  const reg = await readJson<Registry>(registryPath(workspaceId));
  return reg && reg.v === 1 ? reg : { v: 1, connections: [], agentKeys: [] };
}

export async function saveRegistry(workspaceId: string, reg: Registry): Promise<void> {
  await writeJson(registryPath(workspaceId), reg);
}

export async function updateRegistry(
  workspaceId: string,
  fn: (reg: Registry) => Registry | void,
): Promise<Registry> {
  const reg = await loadRegistry(workspaceId);
  const next = fn(reg) ?? reg;
  await saveRegistry(workspaceId, next);
  return next;
}

export async function readKeyIndex(keyId: string): Promise<KeyIndex | null> {
  return readJson<KeyIndex>(keyPath(keyId));
}
export async function writeKeyIndex(keyId: string, idx: KeyIndex): Promise<void> {
  await writeJson(keyPath(keyId), idx);
}
export async function deleteKeyIndex(keyId: string): Promise<void> {
  await removeJson(keyPath(keyId));
}

export async function loadRegistryByKey(wsKey: string): Promise<Registry | null> {
  return readJson<Registry>(registryPathByKey(wsKey));
}
export async function readJob(wsKey: string, jobId: string): Promise<BotJob | null> {
  return readJson<BotJob>(jobPathByKey(wsKey, jobId));
}
export async function writeJob(wsKey: string, job: BotJob): Promise<void> {
  await writeJson(jobPathByKey(wsKey, job.id), job);
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

/** Public view of a connection: never includes ciphertexts or hashes. */
export function publicConnection(c: Connection) {
  const rest: Omit<Connection, "secret" | "replySecretHash"> & { secret?: string; replySecretHash?: string } = { ...c };
  delete rest.secret;
  delete rest.replySecretHash;
  return { ...(rest as Omit<Connection, "secret" | "replySecretHash">), hasSecret: Boolean(c.secret) };
}
