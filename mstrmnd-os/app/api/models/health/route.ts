import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getModelHealth } from "@/lib/models/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Model health from the live gateway catalog, for the dashboard's
 * "Model health" section. Signed-in only; server-side only — no direct
 * gateway calls from the client. Per model in Mstrmnd's curated chain:
 * whether the live catalog lists it and whether it is the configured
 * primary. A model the catalog doesn't list is unlisted, not an error.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const health = await getModelHealth();
  return NextResponse.json(health, {
    headers: { "cache-control": "private, max-age=60" },
  });
}
