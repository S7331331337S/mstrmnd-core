import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTACHMENT_LIMITS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  attachmentDisplayUrl,
  attachmentRef,
  bytesMatchType,
  checkAttachment,
  normalizeMediaType,
  parseAttachmentPath,
  pathFromRef,
  remainingSlots,
  sanitizeFilename,
} from "../lib/attachments";

const WS = "0123456789abcdef0123456789abcdef";
const ID = "123e4567-e89b-12d3-a456-426614174000";
const PATH = `att/${WS}/${ID}/report.pdf`;

test("accepts images, PDFs and text-like files by type or extension", () => {
  assert.deepEqual(checkAttachment({ name: "a.png", size: 10, type: "image/png" }), { ok: true, kind: "image", mediaType: "image/png" });
  assert.equal(checkAttachment({ name: "r.pdf", size: 10, type: "application/pdf" }).ok, true);
  // Browsers report "" for .md and a spreadsheet type for .csv.
  assert.equal(normalizeMediaType("", "notes.md"), "text/markdown");
  assert.equal(normalizeMediaType("application/vnd.ms-excel", "leads.csv"), "text/csv");
  assert.deepEqual(checkAttachment({ name: "leads.csv", size: 10, type: "application/vnd.ms-excel" }), { ok: true, kind: "text", mediaType: "text/csv" });
});

test("rejects unsupported types, empty files and oversize files with a readable reason", () => {
  const exe = checkAttachment({ name: "x.exe", size: 10, type: "application/x-msdownload" });
  assert.equal(exe.ok, false);
  assert.match((exe as { error: string }).error, /only images/);
  assert.equal(checkAttachment({ name: "svg.svg", size: 10, type: "image/svg+xml" }).ok, false, "SVG can carry script");
  assert.equal(checkAttachment({ name: "e.txt", size: 0, type: "text/plain" }).ok, false);
  const big = checkAttachment({ name: "big.png", size: ATTACHMENT_LIMITS.image + 1, type: "image/png" });
  assert.equal(big.ok, false);
  assert.match((big as { error: string }).error, /limit for images is 3\.0 MB/);
});

test("caps files per message", () => {
  assert.equal(remainingSlots(0), MAX_ATTACHMENTS_PER_MESSAGE);
  assert.equal(remainingSlots(MAX_ATTACHMENTS_PER_MESSAGE + 3), 0);
});

test("sanitizes filenames (no paths, controls or traversal)", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFilename("C:\\\\Users\\\\me\\\\Q3 plan.pdf"), "Q3 plan.pdf");
  assert.equal(sanitizeFilename("..hidden"), "hidden");
  assert.equal(sanitizeFilename("a<script>.png"), "a_script_.png");
  assert.equal(sanitizeFilename(""), "file");
  const long = sanitizeFilename(`${"x".repeat(300)}.csv`);
  assert.ok(long.length <= 121 && long.endsWith(".csv"));
});

test("refs round-trip to stored paths and same-origin display URLs only", () => {
  const ref = attachmentRef(PATH);
  assert.equal(ref, `mstrmnd-att:${PATH}`);
  assert.equal(pathFromRef(ref), PATH);
  assert.equal(attachmentDisplayUrl(ref), `/api/attachments/${PATH}`);
  assert.equal(pathFromRef(`/api/attachments/${PATH}`), PATH);
  assert.equal(pathFromRef(`https://core.mstrmnd.dev/api/attachments/${PATH}`), PATH);
  assert.equal(pathFromRef("https://evil.example/x"), null);
  assert.equal(pathFromRef(`mstrmnd-att:att/${WS}/${ID}/../../secrets`), null);
  assert.equal(pathFromRef("mstrmnd-att:att/short/x/y"), null);
  assert.equal(attachmentDisplayUrl(undefined), null);
  assert.deepEqual(parseAttachmentPath(PATH), { workspace: WS, id: ID, filename: "report.pdf" });
});

test("bytes must match the declared type", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pdf = new TextEncoder().encode("%PDF-1.7\n...");
  assert.equal(bytesMatchType(png, "image/png"), true);
  assert.equal(bytesMatchType(pdf, "application/pdf"), true);
  assert.equal(bytesMatchType(pdf, "image/png"), false, "a PDF renamed .png is refused");
  assert.equal(bytesMatchType(new TextEncoder().encode("name,score\nA,1\n"), "text/csv"), true);
  assert.equal(bytesMatchType(new Uint8Array([0x41, 0x00, 0x42]), "text/plain"), false, "binary posing as text");
  assert.equal(bytesMatchType(new Uint8Array([0xff, 0xfe, 0xfd]), "text/plain"), false, "invalid UTF-8");
  assert.equal(bytesMatchType(new TextEncoder().encode("RIFF1234WEBPVP8 "), "image/webp"), true);
});
