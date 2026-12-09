import { NextRequest, NextResponse } from "next/server";
import { blockBots } from "@/lib/bot-guard";
import {
  accountRateLimitKey,
  checkRateLimit,
  ipRateLimitKey,
  recordAttempt,
  SIGNIN_ACCOUNT_POLICY,
  SIGNIN_IP_POLICY,
} from "@/lib/ratelimit";
import { authenticate } from "@/lib/users";
import { signSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { corsPreflight, withCors } from "@/lib/cors";

export const runtime = "nodejs";

/**
 * Sign-in rate limiting (POLICY — see lib/ratelimit.ts for the rationale):
 *  - 5 failed attempts per account per 15 minutes
 *  - 20 attempts per IP per 15 minutes
 * Both keys must pass before authentication runs, and only FAILED sign-ins
 * consume budget — a successful sign-in never counts. A burst ages out on
 * its own when its window expires; accounts are never permanently locked.
 * The 429 response is identical whether or not the account exists.
 */

/** Client IP: first entry of x-forwarded-for (Vercel sets it), else x-real-ip. */
function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

function rateLimited(retryAfterSeconds: number) {
  return withCors(
    NextResponse.json(
      {
        error: "Too many sign-in attempts. Try again shortly.",
        retryAfterSeconds,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds) },
      },
    ),
  );
}

export function OPTIONS() {
  return corsPreflight();
}

/** Native / Expo clients that cannot use the httpOnly cookie need the JWT in the JSON body. */
function wantsBearerToken(bodyClient: string | undefined, req: NextRequest): boolean {
  const header = req.headers.get("x-mstrmnd-client");
  const client = (bodyClient ?? header ?? "").toLowerCase();
  return client === "board" || client === "alliance";
}

export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return withCors(blocked);
  let body: { email?: string; password?: string; client?: string };
  try {
    body = await req.json();
  } catch {
    return withCors(NextResponse.json({ error: "invalid JSON body" }, { status: 400 }));
  }
  // Rate-limit check happens before authentication so a blocked request
  // never spends (or reveals) an auth attempt. Both keys must pass.
  const email = body.email ?? "";
  const ipKey = ipRateLimitKey(clientIp(req));
  const accountKey = accountRateLimitKey(email);
  const [ipState, accountState] = await Promise.all([
    checkRateLimit(ipKey, SIGNIN_IP_POLICY),
    checkRateLimit(accountKey, SIGNIN_ACCOUNT_POLICY),
  ]);
  const over = [ipState, accountState].find((s) => !s.allowed);
  if (over) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((over.resetAt.getTime() - Date.now()) / 1000),
    );
    return rateLimited(retryAfterSeconds);
  }
  let user;
  try {
    user = await authenticate(email, body.password ?? "");
  } catch (err) {
    const message = err instanceof Error ? err.message : "sign in failed";
    const missingDb = /DATABASE_URL/i.test(message);
    return withCors(
      NextResponse.json({ error: message }, { status: missingDb ? 503 : 500 }),
    );
  }
  if (!user) {
    // Failed sign-in: consume budget on both keys. The 401 body stays the
    // same generic message whether or not the account exists.
    await Promise.all([
      recordAttempt(ipKey, SIGNIN_IP_POLICY),
      recordAttempt(accountKey, SIGNIN_ACCOUNT_POLICY),
    ]);
    return withCors(
      NextResponse.json({ error: "Invalid email or password." }, { status: 401 }),
    );
  }
  const token = await signSession({
    userId: user.id,
    email: user.email,
    name: user.name,
    workspaceId: user.workspaceId,
  });
  const includeToken = wantsBearerToken(body.client, req);
  const res = withCors(
    NextResponse.json(includeToken ? { ok: true, user, token } : { ok: true, user }),
  );
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions);
  return res;
}
