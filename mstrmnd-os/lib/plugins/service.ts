import type { SessionUser } from "../session";
import { AGENTS, TOOLS, findTool } from "./catalog";
import { decryptSecret, encryptSecret, encryptionAvailable } from "./crypto";
import { attachedConnectors, botsPreviewEnabled } from "./flag";
import { probeMcp } from "./mcp-probe";
import { loadRegistry, newId, publicConnection, storeBackend, updateRegistry, type Connection } from "./store";
import { checkPublicUrl } from "./url-guard";
import { publicOrigin } from "./grok-bot";

const MAX_CONNECTIONS = 25;

export interface ConnectInput {
  catalogId?: string;
  kind?: "mcp" | "grok-bot";
  name?: string;
  url?: string;
  token?: string;
  auth?: "none" | "bearer" | "connect";
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; status?: number };

function aad(workspaceId: string, connectionId: string): string {
  return `${workspaceId}:${connectionId}`;
}

export function connectionToken(workspaceId: string, c: Connection): string | undefined {
  return c.secret ? decryptSecret(c.secret, aad(workspaceId, c.id)) : undefined;
}

export async function getPluginsState(session: SessionUser) {
  const reg = await loadRegistry(session.workspaceId);
  const connectors = attachedConnectors();
  return {
    storage: storeBackend(),
    encryption: encryptionAvailable(),
    mcpUrl: `${publicOrigin()}/eve/v1/mcp`,
    botsPreview: botsPreviewEnabled(),
    agents: AGENTS,
    tools: TOOLS.map((t) => ({
      ...t,
      connectAvailable: Boolean(t.connector && connectors.has(t.connector)),
    })),
    connections: reg.connections.map(publicConnection),
    agentKeys: reg.agentKeys,
  };
}

export async function connectPlugin(session: SessionUser, input: ConnectInput): Promise<Result<ReturnType<typeof publicConnection>>> {
  const kind = input.kind === "grok-bot" ? "grok-bot" : "mcp";
  const catalog = input.catalogId && input.catalogId !== "custom" ? findTool(input.catalogId) : undefined;
  if (input.catalogId && input.catalogId !== "custom" && !catalog && kind === "mcp") {
    return { ok: false, error: "Unknown plugin.", status: 404 };
  }
  const url = (catalog?.url ?? input.url ?? "").trim();
  const token = input.token?.trim() || undefined;
  let auth: Connection["auth"] = input.auth ?? (token ? "bearer" : "none");
  if (kind === "grok-bot") auth = "bearer";
  if (catalog && !catalog.auth.includes(auth)) {
    return { ok: false, error: `${catalog.name} needs ${catalog.auth.join(" or ")} auth.` };
  }
  if (auth === "connect") {
    if (!catalog?.connector || !attachedConnectors().has(catalog.connector)) {
      return { ok: false, error: "That sign-in isn't set up on this deployment yet." };
    }
  }
  if (auth === "bearer" && !token) return { ok: false, error: kind === "grok-bot" ? "Paste the routine's webhook key." : "Paste a token." };
  if (token && token.length > 4096) return { ok: false, error: "Token is too long." };
  if (token && !encryptionAvailable()) {
    return { ok: false, error: "Credential storage isn't enabled on this deployment yet.", status: 503 };
  }
  const guard = await checkPublicUrl(url);
  if (!guard.ok) return { ok: false, error: guard.error };

  const id = newId("plg");
  const now = new Date().toISOString();
  const name = (input.name?.trim() || catalog?.name || (kind === "grok-bot" ? "Grok Bot" : guard.url.hostname)).slice(0, 60);

  let probe: Awaited<ReturnType<typeof probeMcp>> = { status: "ok", tools: [] };
  if (kind === "mcp" && auth !== "connect") {
    probe = await probeMcp(guard.url.toString(), token);
    if (probe.status !== "ok") {
      return {
        ok: false,
        error:
          probe.status === "auth-required"
            ? token
              ? "The server rejected that token."
              : "This server needs a token."
            : `Couldn't reach an MCP server there: ${probe.detail ?? "no response"}.`,
      };
    }
  }

  const connection: Connection = {
    id,
    catalogId: catalog?.id ?? (kind === "grok-bot" ? "grok-bot" : "custom"),
    kind,
    name,
    url: guard.url.toString(),
    auth,
    secret: token ? encryptSecret(token, aad(session.workspaceId, id)) : undefined,
    secretHint: token ? token.slice(-4) : undefined,
    connector: auth === "connect" ? catalog?.connector : undefined,
    approval: catalog?.approval ?? "always",
    enabled: true,
    status: kind === "grok-bot" ? "unchecked" : auth === "connect" ? "auth-required" : "ok",
    statusDetail: kind === "grok-bot" ? "Webhook saved. Maestro sends work here when you ask." : auth === "connect" ? "You'll be asked to sign in the first time Maestro uses it." : undefined,
    tools: probe.tools,
    createdAt: now,
    checkedAt: kind === "mcp" && auth !== "connect" ? now : undefined,
  };

  try {
    await updateRegistry(session.workspaceId, (reg) => {
      if (reg.connections.length >= MAX_CONNECTIONS) throw new Error(`You can connect up to ${MAX_CONNECTIONS} plugins.`);
      if (reg.connections.some((c) => c.url === connection.url && c.kind === kind)) throw new Error("That server is already connected.");
      reg.connections.push(connection);
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't save." };
  }
  return { ok: true, value: publicConnection(connection) };
}

export async function disconnectPlugin(session: SessionUser, id: string): Promise<boolean> {
  let found = false;
  await updateRegistry(session.workspaceId, (reg) => {
    const before = reg.connections.length;
    reg.connections = reg.connections.filter((c) => c.id !== id);
    found = before !== reg.connections.length;
  });
  return found;
}

export async function setPluginEnabled(session: SessionUser, id: string, enabled: boolean): Promise<boolean> {
  let found = false;
  await updateRegistry(session.workspaceId, (reg) => {
    const c = reg.connections.find((x) => x.id === id);
    if (c) {
      c.enabled = enabled;
      found = true;
    }
  });
  return found;
}

export async function refreshPlugin(session: SessionUser, id: string): Promise<Result<ReturnType<typeof publicConnection>>> {
  const reg = await loadRegistry(session.workspaceId);
  const c = reg.connections.find((x) => x.id === id);
  if (!c) return { ok: false, error: "Not found.", status: 404 };
  if (c.kind !== "mcp" || c.auth === "connect") return { ok: true, value: publicConnection(c) };
  const guard = await checkPublicUrl(c.url);
  const probe = guard.ok
    ? await probeMcp(c.url, connectionToken(session.workspaceId, c))
    : { status: "error" as const, detail: guard.error, tools: [] };
  const updated = await updateRegistry(session.workspaceId, (r) => {
    const x = r.connections.find((y) => y.id === id);
    if (!x) return;
    x.status = probe.status;
    x.statusDetail = probe.detail;
    if (probe.status === "ok") x.tools = probe.tools;
    x.checkedAt = new Date().toISOString();
  });
  const fresh = updated.connections.find((x) => x.id === id);
  return fresh ? { ok: true, value: publicConnection(fresh) } : { ok: false, error: "Not found.", status: 404 };
}
