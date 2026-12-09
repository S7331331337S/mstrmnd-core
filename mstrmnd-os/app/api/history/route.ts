import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listSessions, upsertSession } from "@/lib/chat-history";
import { missingDatabaseStatus } from "@/lib/missing-database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Server-side chat session list — the fix for core's missing server-side
 * session list (chatbot salvage priority #3: history API design, against
 * Third-Mind Postgres, not the template schema). The dashboard's
 * "Maestro sessions" section and the workspace monitor read from here,
 * not from browser localStorage, so the list is the same in every browser.
 *
 * GET  — the workspace's sessions, newest first ({ id, title, updatedAt }).
 * POST — upsert one ({ sessionId, title? }); the chat surface posts here
 *        best-effort on session change.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 20);
  try {
    const sessions = await listSessions(session.workspaceId, limit);
    return NextResponse.json({
      sessions: sessions.map((s) => ({
        id: s.sessionId,
        title: s.title,
        updatedAt: s.updatedAt,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Chat history is unavailable." },
      { status: missingDatabaseStatus(err, 500) },
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !b.sessionId.trim()) {
    return NextResponse.json({ error: "sessionId is required." }, { status: 400 });
  }
  if (b.title !== undefined && typeof b.title !== "string") {
    return NextResponse.json({ error: "title must be a string." }, { status: 400 });
  }
  try {
    const row = await upsertSession(session.workspaceId, b.sessionId, b.title);
    return NextResponse.json({
      ok: true,
      session: { id: row.sessionId, title: row.title, updatedAt: row.updatedAt },
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Chat history is unavailable." },
      { status: missingDatabaseStatus(err, 500) },
    );
  }
}
