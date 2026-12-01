import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { kindOf } from "@/lib/attachments";
import { loadAttachment, ownsAttachment } from "@/lib/attachment-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serve a stored attachment to the workspace that uploaded it. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { path } = await ctx.params;
  const pathname = path.map((p) => decodeURIComponent(p)).join("/");
  // Same 404 for "not yours" and "doesn't exist", so paths can't be probed.
  if (!ownsAttachment(pathname, session.workspaceId)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const file = await loadAttachment(pathname);
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });

  const kind = kindOf(file.mediaType);
  // Images and PDFs render inline; everything else downloads as text so a
  // stored file can never execute as HTML/JS on our origin.
  const type = kind === "text" ? "text/plain; charset=utf-8" : kind ? file.mediaType : "application/octet-stream";
  const name = pathname.split("/").pop() ?? "file";
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "content-type": type,
      "content-length": String(file.bytes.length),
      "content-disposition": `${kind ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
