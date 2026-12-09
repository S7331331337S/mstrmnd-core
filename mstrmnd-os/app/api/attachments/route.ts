import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { blockBots } from "@/lib/bot-guard";
import { getAttachmentStatus } from "@/lib/attachment-status";
import { attachmentDisplayUrl, attachmentRef, bytesMatchType, checkAttachment } from "@/lib/attachments";
import { saveAttachment, storageBackend } from "@/lib/attachment-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Session-gated diagnostic: which storage backend attachments would use
 * right now, and the human fix when none is wired. The dashboard reads
 * this instead of guessing. No secret values are returned.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(getAttachmentStatus());
}

/**
 * Upload one chat attachment (multipart field `file`). Returns the eve file
 * part reference and a same-origin URL the owner can view it at.
 */
export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (storageBackend() === "none") {
    return NextResponse.json({ error: "Attachments are not configured on this deployment." }, { status: 503 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a multipart upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file in the upload." }, { status: 400 });

  const check = checkAttachment({ name: file.name, size: file.size, type: file.type });
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 413 });

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!bytesMatchType(bytes, check.mediaType)) {
    return NextResponse.json(
      { error: `${file.name} doesn't look like a valid ${check.mediaType} file.` },
      { status: 415 },
    );
  }

  try {
    const pathname = await saveAttachment(session.workspaceId, file.name, check.mediaType, bytes);
    const ref = attachmentRef(pathname);
    return NextResponse.json({
      ref,
      url: attachmentDisplayUrl(ref),
      filename: pathname.split("/").pop(),
      mediaType: check.mediaType,
      size: bytes.length,
      kind: check.kind,
    });
  } catch (err) {
    console.error("[attachments] upload failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Upload failed. Try again." }, { status: 502 });
  }
}
