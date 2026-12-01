import { NextRequest, NextResponse } from "next/server";
import { readBotJob } from "@/lib/plugins/grok-bot";
import { fail, requirePlugins } from "../../_guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Status / reply of a job handed to a Grok Bot. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/plugins/jobs/[id]">) {
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  const job = await readBotJob(g.session.workspaceId, id).catch(() => null);
  return job ? NextResponse.json({ job }) : fail("Not found.", 404);
}
