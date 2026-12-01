import { NextRequest, NextResponse } from "next/server";
import { blockBots } from "@/lib/bot-guard";
import { connectPlugin, getPluginsState } from "@/lib/plugins/service";
import { fail, requirePlugins } from "./_guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Catalog + this user's connections and agent keys (never secrets). */
export async function GET() {
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await getPluginsState(g.session));
  } catch (err) {
    return fail(err);
  }
}

/** Connect a catalog plugin, a custom MCP server, or a Grok Bot webhook. */
export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail("Expected JSON.", 400);
  }
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  try {
    const result = await connectPlugin(g.session, {
      catalogId: str(body.catalogId),
      kind: body.kind === "grok-bot" ? "grok-bot" : "mcp",
      name: str(body.name),
      url: str(body.url),
      token: str(body.token),
      auth: body.auth === "connect" || body.auth === "bearer" || body.auth === "none" ? body.auth : undefined,
    });
    if (!result.ok) return fail(result.error, result.status ?? 400);
    return NextResponse.json({ connection: result.value });
  } catch (err) {
    return fail(err);
  }
}
