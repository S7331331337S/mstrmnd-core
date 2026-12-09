import { NextRequest, NextResponse } from "next/server";
import { blockBots } from "@/lib/bot-guard";
import { createUser } from "@/lib/users";
import { NotAllowlistedError } from "@/lib/signup-allowlist";
import { signSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  let body: { email?: string; name?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const email = body.email?.trim() ?? "";
  const password = body.password ?? "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 },
    );
  }
  try {
    const user = await createUser({ email, name: body.name ?? "", password });
    const token = await signSession({
      userId: user.id,
      email: user.email,
      name: user.name,
      workspaceId: user.workspaceId,
    });
    const res = NextResponse.json({ ok: true, user });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
    return res;
  } catch (err) {
    if (err instanceof NotAllowlistedError) {
      // No user, workspace, or session was created. The client routes the
      // visitor to the early-access request flow instead.
      return NextResponse.json(
        { error: err.message, earlyAccess: true },
        { status: 403 },
      );
    }
    const message = err instanceof Error ? err.message : "sign up failed";
    const missingDb = /DATABASE_URL/i.test(message);
    return NextResponse.json(
      { error: message },
      { status: missingDb ? 503 : 409 },
    );
  }
}
