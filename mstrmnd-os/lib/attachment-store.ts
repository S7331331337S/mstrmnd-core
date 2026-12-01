import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { get, put } from "@vercel/blob";
import { parseAttachmentPath, sanitizeFilename } from "./attachments";

/**
 * Private storage for chat attachments. Vercel Blob (a private store) when the
 * project is connected to one; the local disk under MSTRMND_HOME otherwise,
 * which is only allowed outside production so a misconfigured deploy fails
 * loudly instead of writing to an ephemeral filesystem.
 */

export function workspaceKey(workspaceId: string): string {
  return createHash("sha256").update(`mstrmnd-att:${workspaceId}`).digest("hex").slice(0, 32);
}

function blobConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID);
}

export function storageBackend(env: Record<string, string | undefined> = process.env): "blob" | "disk" | "none" {
  if (blobConfigured(env)) return "blob";
  return env.VERCEL_ENV === "production" || env.VERCEL === "1" ? "none" : "disk";
}

function diskRoot(): string {
  return path.join(process.env.MSTRMND_HOME ?? path.join(process.cwd(), ".mstrmnd"), "attachments");
}

/** True when `pathname` belongs to the caller's workspace. */
export function ownsAttachment(pathname: string, workspaceId: string | undefined | null): boolean {
  const parsed = parseAttachmentPath(pathname);
  return Boolean(parsed && workspaceId && parsed.workspace === workspaceKey(workspaceId));
}

export async function saveAttachment(
  workspaceId: string,
  filename: string,
  mediaType: string,
  bytes: Buffer,
): Promise<string> {
  const pathname = `att/${workspaceKey(workspaceId)}/${randomUUID()}/${sanitizeFilename(filename)}`;
  const backend = storageBackend();
  if (backend === "none") throw new Error("Attachment storage is not configured.");
  if (backend === "blob") {
    await put(pathname, bytes, {
      access: "private",
      contentType: mediaType,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return pathname;
  }
  const file = path.join(diskRoot(), pathname);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  await writeFile(`${file}.type`, mediaType);
  return pathname;
}

export async function loadAttachment(
  pathname: string,
): Promise<{ bytes: Buffer; mediaType: string } | null> {
  if (!parseAttachmentPath(pathname)) return null;
  const backend = storageBackend();
  if (backend === "blob") {
    const res = await get(pathname, { access: "private" });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    const bytes = Buffer.from(await new Response(res.stream).arrayBuffer());
    return { bytes, mediaType: res.blob.contentType || "application/octet-stream" };
  }
  if (backend === "none") return null;
  const file = path.join(diskRoot(), pathname);
  if (!file.startsWith(diskRoot() + path.sep)) return null;
  try {
    const [bytes, mediaType] = await Promise.all([readFile(file), readFile(`${file}.type`, "utf8")]);
    return { bytes, mediaType };
  } catch {
    return null;
  }
}
