import { NextRequest, NextResponse } from "next/server";
import { blockBots } from "@/lib/bot-guard";
import { createAgentKey } from "@/lib/plugins/agent-keys";
import { fail, requirePlugins } from "../_guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Create an agent key. The plaintext is returned once and never stored. */
export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const g = await requirePlugins();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as { label?: unknown; client?: unknown };
  try {
    const { key, token } = await createAgentKey(
      g.session,
      typeof body.label === "string" ? body.label : "",
      typeof body.client === "string" ? body.client : "",
    );
    return NextResponse.json({ key, token }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    return /up to \d+/.test(msg) ? fail(msg, 400) : fail(err);
  }
}
