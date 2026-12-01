import { NextRequest, NextResponse } from "next/server";
import { readBearerToken } from "@/lib/session";
import { pluginsEnabled } from "@/lib/plugins/flag";
import { acceptBotReply } from "@/lib/plugins/grok-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public callback a Grok Bot routine POSTs its answer to. Authenticated by
 * the per-job reply token (Bearer), stored only as a hash. Body:
 * `{ job_id, reply }`, capped at 64 KB.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/plugins/callback/grok-bot/[ws]/[job]">) {
  if (!pluginsEnabled()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { ws, job } = await ctx.params;
  const raw = await req.text();
  if (raw.length > 70_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let reply = raw;
  try {
    const parsed = JSON.parse(raw) as { reply?: unknown; job_id?: unknown };
    if (typeof parsed.job_id === "string" && parsed.job_id !== job) {
      return NextResponse.json({ error: "job mismatch" }, { status: 400 });
    }
    if (typeof parsed.reply === "string") reply = parsed.reply;
  } catch {
    // plain-text replies are accepted as-is
  }
  if (!reply.trim()) return NextResponse.json({ error: "empty reply" }, { status: 400 });
  const result = await acceptBotReply(ws, job, readBearerToken(req.headers.get("authorization")), reply).catch(() => "not-found" as const);
  const status = { ok: 200, duplicate: 200, "not-found": 404, unauthorized: 401 }[result];
  return NextResponse.json({ ok: result === "ok" || result === "duplicate" }, { status });
}
