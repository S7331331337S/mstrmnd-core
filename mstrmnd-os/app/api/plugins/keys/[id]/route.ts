import { NextRequest, NextResponse } from "next/server";
import { revokeAgentKey } from "@/lib/plugins/agent-keys";
import { fail, requirePlugins } from "../../_guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/plugins/keys/[id]">) {
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  try {
    return (await revokeAgentKey(g.session, id)) ? NextResponse.json({ ok: true }) : fail("Not found.", 404);
  } catch (err) {
    return fail(err);
  }
}
