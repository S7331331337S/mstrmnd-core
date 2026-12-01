import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { pluginsEnabled } from "@/lib/plugins/flag";
import type { SessionUser } from "@/lib/session";

/** Signed-in + feature-flagged, or an error response. */
export async function requirePlugins(): Promise<{ session: SessionUser } | { response: NextResponse }> {
  if (!pluginsEnabled()) return { response: NextResponse.json({ error: "not found" }, { status: 404 }) };
  const session = await getSession();
  if (!session) return { response: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  return { session };
}

export function fail(error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : String(error);
  if (status >= 500) console.error("[plugins]", message);
  return NextResponse.json({ error: status >= 500 ? "Something went wrong. Try again." : message }, { status });
}
