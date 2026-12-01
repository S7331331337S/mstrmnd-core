import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";
import { always, never, once } from "eve/tools/approval";
import { pluginsEnabled } from "../../lib/plugins/flag";
import { loadRegistry, type Connection } from "../../lib/plugins/store";
import { connectionToken } from "../../lib/plugins/service";

/**
 * Per-user plugins → eve MCP connections. Each enabled MCP connection on the
 * Plugins page becomes a connection Maestro can search (`eve__search`) and
 * call (`eve__tool`). Bearer tokens are decrypted only inside `getToken`, at
 * call time; the memo holds connection metadata, never secrets. OAuth
 * entries go through Vercel Connect (`connect()`), which owns consent,
 * encrypted token storage and refresh.
 */

const APPROVAL = { always: always(), once: once(), never: never() } as const;

function slug(name: string, id: string, used: Set<string>): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  if (!/^[a-z]/.test(base)) base = `p_${base}`;
  if (base === "eve" || base.startsWith("eve_")) base = `p_${base}`;
  let name2 = base;
  if (used.has(name2)) name2 = `${base}_${id.slice(-6)}`;
  used.add(name2);
  return name2;
}

type MemoConn = Pick<Connection, "id" | "name" | "url" | "auth" | "connector" | "approval" | "catalogId"> & { tools: string[] };

export default defineDynamic(async (ctx) => {
  if (!pluginsEnabled()) return null;
  const principal = ctx.session.auth.current;
  if (principal?.principalType !== "user") return null;
  const workspaceId = principal.attributes?.workspaceId;
  if (typeof workspaceId !== "string" || !workspaceId) return null;

  // Re-read once per turn so a plugin connected mid-conversation shows up on
  // the next message.
  const conns = await ctx.memo(`plugins:${workspaceId}:${ctx.turn?.id ?? "none"}`, async (): Promise<MemoConn[]> => {
    try {
      const reg = await loadRegistry(workspaceId);
      return reg.connections
        .filter((c) => c.kind === "mcp" && c.enabled)
        .map((c) => ({
          id: c.id,
          name: c.name,
          url: c.url,
          auth: c.auth,
          connector: c.connector,
          approval: c.approval,
          catalogId: c.catalogId,
          tools: c.tools.slice(0, 12).map((t) => t.name),
        }));
    } catch {
      return [];
    }
  });
  if (conns.length === 0) return null;

  const used = new Set<string>();
  return Object.fromEntries(
    conns.map((c) => {
      const toolHint = c.tools.length ? ` Tools include: ${c.tools.join(", ")}.` : "";
      const description = `${c.name} — a plugin this user connected (${new URL(c.url).hostname}).${toolHint}`;
      const base = {
        url: c.url,
        description: description.slice(0, 500),
        instanceKey: c.id,
        approval: APPROVAL[c.approval] ?? always(),
      };
      if (c.auth === "connect" && c.connector) {
        return [slug(c.name, c.id, used), defineMcpClientConnection({ ...base, auth: connect(c.connector) })];
      }
      if (c.auth === "bearer") {
        return [
          slug(c.name, c.id, used),
          defineMcpClientConnection({
            ...base,
            auth: {
              principalType: "user",
              getToken: async () => {
                const reg = await loadRegistry(workspaceId);
                const full = reg.connections.find((x) => x.id === c.id && x.enabled);
                const token = full ? connectionToken(workspaceId, full) : undefined;
                if (!token) throw new Error("This plugin was disconnected.");
                return { token };
              },
            },
          }),
        ];
      }
      return [slug(c.name, c.id, used), defineMcpClientConnection(base)];
    }),
  );
});
