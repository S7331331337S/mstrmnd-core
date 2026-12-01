/**
 * Chat attachments: shared (client + server) rules for what a person may
 * attach, how big it may be, and how a stored file is referenced.
 *
 * Flow: the composer uploads each file to `POST /api/attachments`, which
 * stores it privately (Vercel Blob, or the local disk in dev) and returns a
 * `mstrmnd-att:` reference. The message carries that reference as an eve file
 * part; the eve channel's `fetchFile` resolves it server-side (checking the
 * caller's workspace), so bytes never pass through the chat request and the
 * reference survives reloads in session history.
 */

export const ATTACHMENT_SCHEME = "mstrmnd-att:";
export const ATTACHMENT_ROUTE = "/api/attachments";
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;

export type AttachmentKind = "image" | "pdf" | "text";

/**
 * Per-kind caps. Images stay under eve's 3 MiB native-image limit so the model
 * receives the pixels; PDFs and text stay under the Vercel Functions request
 * body limit (4.5 MB) for the server upload.
 */
export const ATTACHMENT_LIMITS: Record<AttachmentKind, number> = {
  image: 3 * 1024 * 1024,
  pdf: 4 * 1024 * 1024,
  text: 1024 * 1024,
};

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const TEXT_TYPES = new Set([
  "text/plain",
  "text/csv",
  "text/markdown",
  "text/x-markdown",
  "application/json",
]);
const EXT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  markdown: "text/markdown",
  json: "application/json",
};

/** `accept` attribute for the file picker. */
export const ATTACHMENT_ACCEPT = [
  ...IMAGE_TYPES,
  "application/pdf",
  ...TEXT_TYPES,
  ".md",
  ".csv",
  ".txt",
  ".json",
].join(",");

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

/**
 * The media type we trust for a file: the browser's type when it's one we
 * accept, else the one its extension implies (browsers often report "" for
 * .md or "application/vnd.ms-excel" for .csv).
 */
export function normalizeMediaType(mediaType: string, filename: string): string {
  const t = (mediaType || "").toLowerCase().split(";")[0].trim();
  if (IMAGE_TYPES.has(t) || t === "application/pdf" || TEXT_TYPES.has(t)) {
    return t === "text/x-markdown" ? "text/markdown" : t;
  }
  return EXT_TYPES[extOf(filename)] ?? t;
}

export function kindOf(mediaType: string): AttachmentKind | null {
  if (IMAGE_TYPES.has(mediaType)) return "image";
  if (mediaType === "application/pdf") return "pdf";
  if (TEXT_TYPES.has(mediaType)) return "text";
  return null;
}

export type AttachmentCheck =
  | { ok: true; kind: AttachmentKind; mediaType: string }
  | { ok: false; error: string };

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Validate one file by name, size and type (client and server use the same rule). */
export function checkAttachment(file: { name: string; size: number; type: string }): AttachmentCheck {
  const mediaType = normalizeMediaType(file.type, file.name);
  const kind = kindOf(mediaType);
  if (!kind) {
    return { ok: false, error: `${file.name}: only images (PNG, JPEG, GIF, WebP), PDFs, and text, CSV, Markdown or JSON files can be attached.` };
  }
  if (file.size <= 0) return { ok: false, error: `${file.name} is empty.` };
  const max = ATTACHMENT_LIMITS[kind];
  if (file.size > max) {
    return { ok: false, error: `${file.name} is ${formatBytes(file.size)}; the limit for ${kind === "pdf" ? "PDFs" : kind === "image" ? "images" : "text files"} is ${formatBytes(max)}.` };
  }
  return { ok: true, kind, mediaType };
}

/** How many more files fit in this message. */
export function remainingSlots(current: number): number {
  return Math.max(0, MAX_ATTACHMENTS_PER_MESSAGE - current);
}

/** Strip any path, control and unsafe characters; keep the extension. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim();
  if (!cleaned) return "file";
  if (cleaned.length <= 120) return cleaned;
  const ext = extOf(cleaned);
  return ext ? `${cleaned.slice(0, 115 - ext.length)}….${ext}` : cleaned.slice(0, 120);
}

/** Stored pathname shape: att/<workspace hash>/<uuid>/<filename>. */
const PATH_RE = /^att\/([a-f0-9]{32})\/([a-f0-9-]{36})\/([^/]{1,140})$/;

export function parseAttachmentPath(pathname: string): { workspace: string; id: string; filename: string } | null {
  const m = PATH_RE.exec(pathname);
  if (!m) return null;
  if (m[3].includes("..")) return null;
  return { workspace: m[1], id: m[2], filename: m[3] };
}

export function attachmentRef(pathname: string): string {
  return `${ATTACHMENT_SCHEME}${pathname}`;
}

/** Pathname from a `mstrmnd-att:` ref (or the app URL for one); null for anything else. */
export function pathFromRef(ref: string | undefined | null): string | null {
  if (!ref) return null;
  let path: string | null = null;
  if (ref.startsWith(ATTACHMENT_SCHEME)) path = ref.slice(ATTACHMENT_SCHEME.length);
  else {
    const i = ref.indexOf(`${ATTACHMENT_ROUTE}/`);
    if (i >= 0 && (i === 0 || /^https?:\/\/[^/]+$/.test(ref.slice(0, i)))) {
      path = ref.slice(i + ATTACHMENT_ROUTE.length + 1).split(/[?#]/)[0];
      try {
        path = path.split("/").map(decodeURIComponent).join("/");
      } catch {
        return null;
      }
    }
  }
  return path && parseAttachmentPath(path) ? path : null;
}

/** Same-origin URL that serves a stored attachment to its owner. */
export function attachmentDisplayUrl(ref: string | undefined | null): string | null {
  const path = pathFromRef(ref);
  if (!path) return null;
  return `${ATTACHMENT_ROUTE}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * Check that the bytes really are what the media type claims (magic numbers
 * for images and PDFs; no NULs and valid UTF-8 for text), so a renamed binary
 * can't be stored as an image or text file.
 */
export function bytesMatchType(bytes: Uint8Array, mediaType: string): boolean {
  const b = bytes;
  const ascii = (start: number, s: string) => [...s].every((c, i) => b[start + i] === c.charCodeAt(0));
  switch (mediaType) {
    case "image/png":
      return b[0] === 0x89 && ascii(1, "PNG");
    case "image/jpeg":
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/gif":
      return ascii(0, "GIF8");
    case "image/webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "application/pdf":
      return ascii(0, "%PDF-");
    default: {
      if (kindOf(mediaType) !== "text") return false;
      const head = b.subarray(0, 8192);
      if (head.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, Math.min(b.length, 64 * 1024)));
        return true;
      } catch {
        // A multi-byte character cut at the 64 KB boundary is fine.
        return b.length > 64 * 1024;
      }
    }
  }
}
