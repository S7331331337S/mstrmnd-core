import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getCatalog } from "@/lib/models/catalog";
import { modelChain } from "@/lib/models/select";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The AI Gateway chat models the person can pick from, with context window,
 * pricing and capabilities. Signed-in only; the list itself is cached
 * server-side (10 min) and falls back to a built-in snapshot if the Gateway
 * can't be reached.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { models, source } = await getCatalog();
  const chain = modelChain();
  return NextResponse.json(
    {
      source,
      default: chain[0],
      fallbacks: chain.slice(1),
      models: models.map((m) => ({ ...m, description: m.description.slice(0, 180) })),
    },
    { headers: { "cache-control": "private, max-age=300" } },
  );
}
