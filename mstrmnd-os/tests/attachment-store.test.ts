import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as store from "../lib/attachment-store";

process.env.MSTRMND_HOME = mkdtempSync(path.join(tmpdir(), "mstrmnd-att-"));
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;


test("backend: Blob when connected, disk locally, refuse on Vercel without a store", () => {
  assert.equal(store.storageBackend({ BLOB_READ_WRITE_TOKEN: "x" }), "blob");
  assert.equal(store.storageBackend({ BLOB_STORE_ID: "store_1", VERCEL: "1" }), "blob");
  assert.equal(store.storageBackend({}), "disk");
  assert.equal(store.storageBackend({ VERCEL: "1" }), "none");
  assert.equal(store.storageBackend({ VERCEL_ENV: "production" }), "none");
});

test("save → load round-trip, scoped to the uploading workspace", async () => {
  const bytes = Buffer.from("name,score\nAda,9\n");
  const p = await store.saveAttachment("ws_alpha", "../leads.csv", "text/csv", bytes);
  assert.match(p, /^att\/[a-f0-9]{32}\/[a-f0-9-]{36}\/leads\.csv$/);
  assert.equal(store.ownsAttachment(p, "ws_alpha"), true);
  assert.equal(store.ownsAttachment(p, "ws_beta"), false, "another workspace can't read it");
  assert.equal(store.ownsAttachment(p, undefined), false);
  const got = await store.loadAttachment(p);
  assert.ok(got);
  assert.equal(got.mediaType, "text/csv");
  assert.equal(got.bytes.toString(), bytes.toString());
  assert.equal(await store.loadAttachment("att/../../etc/passwd"), null);
  assert.notEqual(store.workspaceKey("ws_alpha"), store.workspaceKey("ws_beta"));
});
