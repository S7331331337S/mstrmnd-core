import { NextRequest, NextResponse } from "next/server";
import { disconnectPlugin, refreshPlugin, setPluginEnabled } from "@/lib/plugins/service";
import { fail, requirePlugins } from "../_guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Disconnect (deletes the stored, encrypted credential with it). */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/plugins/[id]">) {
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  try {
    return (await disconnectPlugin(g.session, id))
      ? NextResponse.json({ ok: true })
      : fail("Not found.", 404);
  } catch (err) {
    return fail(err);
  }
}

/** `{ action: "refresh" }` re-probes tools; `{ enabled: boolean }` toggles. */
export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/plugins/[id]">) {
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { action?: string; enabled?: unknown };
  try {
    if (typeof body.enabled === "boolean") {
      return (await setPluginEnabled(g.session, id, body.enabled)) ? NextResponse.json({ ok: true }) : fail("Not found.", 404);
    }
    const r = await refreshPlugin(g.session, id);
    return r.ok ? NextResponse.json({ connection: r.value }) : fail(r.error, r.status ?? 400);
  } catch (err) {
    return fail(err);
  }
}
