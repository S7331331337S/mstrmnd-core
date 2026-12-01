import { NextRequest, NextResponse } from "next/server";
import { getRun, start } from "workflow/api";
import { longRunPoc } from "@/workflows/long-run-poc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Long-running agent PoC (docs/long-running-agents.md). Never served in
 * production, and only when MSTRMND_LONG_RUN_POC=1. Preview deployments sit
 * behind Vercel Authentication.
 *   POST { minutes } → { runId }
 *   GET  ?runId=…    → { status, result }
 */
function allowed(): boolean {
  return process.env.VERCEL_ENV !== "production" && process.env.MSTRMND_LONG_RUN_POC === "1";
}

export async function POST(req: NextRequest) {
  if (!allowed()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { minutes?: unknown };
  const minutes = typeof body.minutes === "number" ? body.minutes : 6;
  const run = await start(longRunPoc, [minutes]);
  return NextResponse.json({ runId: run.runId, minutes, startedAt: new Date().toISOString() });
}

export async function GET(req: NextRequest) {
  if (!allowed()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const runId = req.nextUrl.searchParams.get("runId");
  if (!runId || !/^[\w-]{6,80}$/.test(runId)) return NextResponse.json({ error: "runId required" }, { status: 400 });
  try {
    const run = getRun(runId);
    const status = await run.status;
    const result = status === "completed" ? await run.returnValue : null;
    return NextResponse.json({ runId, status, result });
  } catch {
    return NextResponse.json({ error: "run not found" }, { status: 404 });
  }
}
