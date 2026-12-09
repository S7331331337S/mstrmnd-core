import { NextResponse, type NextRequest } from "next/server";
import { checkBotId } from "botid/server";

/**
 * Vercel BotID (Basic, free on every plan) on browser-facing write routes.
 * The browser side is wired in instrumentation-client.ts, which tags fetches
 * to the same paths. Native clients (the Board / Alliance apps send
 * `x-mstrmnd-client`) can't run the BotID script, so they're exempt here;
 * Firewall rate limits cover them (see /docs/vercel-features.md).
 *
 * Returns a 403 response for a detected bot, or null to continue.
 */
export async function blockBots(req: NextRequest): Promise<NextResponse | null> {
  const client = (req.headers.get("x-mstrmnd-client") ?? "").toLowerCase();
  if (client === "board" || client === "alliance") return null;
  try {
    const verdict = await checkBotId();
    if (verdict.isBot && !verdict.isVerifiedBot) {
      return NextResponse.json({ error: "Request blocked." }, { status: 403 });
    }
  } catch (err) {
    // Fail open: a BotID outage must not lock people out of sign-in.
    console.warn("[botid] check failed", err instanceof Error ? err.message : err);
  }
  return null;
}

/** Keep in sync with instrumentation-client.ts. */
export const BOT_PROTECTED = [
  { path: "/api/auth/signin", method: "POST" },
  { path: "/api/auth/signup", method: "POST" },
  { path: "/api/early-access", method: "POST" },
  { path: "/api/third-mind", method: "POST" },
  { path: "/api/attachments", method: "POST" },
  { path: "/api/plugins", method: "POST" },
  { path: "/api/plugins/keys", method: "POST" },
] as const;
