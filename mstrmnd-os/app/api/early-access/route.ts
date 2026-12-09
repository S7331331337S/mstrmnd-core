import { NextRequest, NextResponse } from "next/server";
import { blockBots } from "@/lib/bot-guard";
import { getSession } from "@/lib/auth";
import { requestEarlyAccess, listEarlyAccessRequests } from "@/lib/early-access";

export const runtime = "nodejs";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Public intake: anyone may request early access (BotID-guarded). */
export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  let body: { email?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const email = body.email?.trim() ?? "";
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  try {
    await requestEarlyAccess(email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "request failed";
    const missingDb = /DATABASE_URL/i.test(message);
    return NextResponse.json(
      { error: message },
      { status: missingDb ? 503 : 500 },
    );
  }
}

/** Owner read path: signed-in session required. */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Sign in to view early access requests." },
      { status: 401 },
    );
  }
  const requests = await listEarlyAccessRequests();
  return NextResponse.json({ ok: true, requests });
}
