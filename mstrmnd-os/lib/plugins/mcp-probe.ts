import type { McpTool } from "./store";

/**
 * Minimal MCP client used only to *probe* a server from the Plugins page:
 * does it answer, does it need auth, and which tools does it publish. The chat
 * agent itself talks to connected servers through eve's MCP client
 * (agent/connections/plugins.ts); this never runs tools.
 *
 * Tries the classic Streamable HTTP handshake (initialize → tools/list) and
 * falls back to the stateless MCP 2026-07-28 form (per-request `_meta`), which
 * modern-only servers such as vgpu.sh require.
 */

export interface ProbeResult {
  status: "ok" | "error" | "auth-required";
  detail?: string;
  tools: McpTool[];
  protocol?: string;
}

const CLASSIC = "2025-11-25";
const MODERN = "2026-07-28";
const TIMEOUT_MS = 10_000;
const MAX_BODY = 2 * 1024 * 1024;
const CLIENT = { name: "mstrmnd", version: "0.1.0" };

type Rpc = { result?: unknown; error?: { message?: string; code?: number } };

async function post(
  url: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<{ status: number; rpc: Rpc | null; session?: string }> {
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return { status: res.status, rpc: null };
  const text = (await res.text()).slice(0, MAX_BODY);
  const ct = res.headers.get("content-type") ?? "";
  let payload = text;
  if (ct.includes("text/event-stream")) {
    const data = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    // The JSON-RPC response is the last data line that parses with an id.
    payload = data.reverse().find((d) => d.includes('"id"')) ?? "";
  }
  let rpc: Rpc | null = null;
  try {
    rpc = payload ? (JSON.parse(payload) as Rpc) : null;
  } catch {
    rpc = null;
  }
  return { status: res.status, rpc, session: res.headers.get("mcp-session-id") ?? undefined };
}

function toTools(result: unknown): { tools: McpTool[]; next?: string } {
  const r = result as { tools?: unknown; nextCursor?: unknown };
  const list = Array.isArray(r?.tools) ? r.tools : [];
  const tools = list.slice(0, 200).map((t: Record<string, unknown>) => {
    const ann = (t.annotations ?? {}) as { readOnlyHint?: boolean; destructiveHint?: boolean };
    return {
      name: String(t.name ?? "").slice(0, 128),
      description: typeof t.description === "string" ? t.description.slice(0, 300) : undefined,
      readOnly: ann.readOnlyHint === true ? true : undefined,
      destructive: ann.destructiveHint === true ? true : undefined,
    };
  }).filter((t) => t.name);
  return { tools, next: typeof r?.nextCursor === "string" ? r.nextCursor : undefined };
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function classic(url: string, token?: string): Promise<ProbeResult | null> {
  const init = await post(
    url,
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: CLASSIC, capabilities: {}, clientInfo: CLIENT } },
    authHeaders(token),
  );
  if (init.status === 401 || init.status === 403) return { status: "auth-required", detail: `HTTP ${init.status}`, tools: [] };
  if (!init.rpc || init.rpc.error || !init.rpc.result) return null;
  const proto = (init.rpc.result as { protocolVersion?: string }).protocolVersion ?? CLASSIC;
  const h: Record<string, string> = { ...authHeaders(token), "MCP-Protocol-Version": proto };
  if (init.session) h["Mcp-Session-Id"] = init.session;
  await post(url, { jsonrpc: "2.0", method: "notifications/initialized" }, h).catch(() => undefined);
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await post(url, { jsonrpc: "2.0", id: 2 + page, method: "tools/list", params: cursor ? { cursor } : {} }, h);
    if (res.status === 401 || res.status === 403) return { status: "auth-required", detail: `HTTP ${res.status}`, tools: [] };
    if (!res.rpc || res.rpc.error) {
      return { status: "error", detail: res.rpc?.error?.message ?? `tools/list failed (HTTP ${res.status})`, tools };
    }
    const parsed = toTools(res.rpc.result);
    tools.push(...parsed.tools);
    if (!parsed.next) break;
    cursor = parsed.next;
  }
  return { status: "ok", tools, protocol: proto };
}

async function modern(url: string, token?: string): Promise<ProbeResult> {
  const res = await post(
    url,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN,
          "io.modelcontextprotocol/clientInfo": CLIENT,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    { ...authHeaders(token), "MCP-Protocol-Version": MODERN, "Mcp-Method": "tools/list" },
  );
  if (res.status === 401 || res.status === 403) return { status: "auth-required", detail: `HTTP ${res.status}`, tools: [] };
  if (!res.rpc || res.rpc.error) {
    return { status: "error", detail: res.rpc?.error?.message ?? `Not an MCP server (HTTP ${res.status})`, tools: [] };
  }
  return { status: "ok", tools: toTools(res.rpc.result).tools, protocol: MODERN };
}

export async function probeMcp(url: string, token?: string): Promise<ProbeResult> {
  try {
    return (await classic(url, token)) ?? (await modern(url, token));
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "TimeoutError" ? "Timed out after 10s" : err.message) : "Request failed";
    return { status: "error", detail: msg.slice(0, 200), tools: [] };
  }
}
