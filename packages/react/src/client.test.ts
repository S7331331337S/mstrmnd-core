import assert from "node:assert/strict";
import { test } from "node:test";
import { createMstrmndClient, MstrmndHttpError } from "./client.ts";

function fakeFetch(status: number, body: unknown, seen: { url?: URL; init?: RequestInit } = {}) {
  const f = (async (url: URL, init?: RequestInit) => {
    seen.url = url;
    seen.init = init;
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, seen };
}

test("searchMemory builds query string and trims trailing slash", async () => {
  const { f, seen } = fakeFetch(200, []);
  const c = createMstrmndClient({ baseUrl: "http://h/", fetch: f });
  await c.searchMemory("hello world", 5);
  assert.equal(seen.url?.toString(), "http://h/v1/memory?q=hello+world&limit=5");
});

test("run defaults to dryRun and posts JSON", async () => {
  const { f, seen } = fakeFetch(200, { runId: "r1", status: "done", steps: 1 });
  const c = createMstrmndClient({ baseUrl: "http://h", fetch: f });
  await c.run("ship it");
  assert.deepEqual(JSON.parse(String(seen.init?.body)), { goal: "ship it", dryRun: true });
});

test("approveDraft sends the approval header; errors surface host message", async () => {
  const { f, seen } = fakeFetch(403, { error: "approval token required" });
  const c = createMstrmndClient({ baseUrl: "http://h", fetch: f });
  await assert.rejects(
    () => c.approveDraft("d 1", "tok"),
    (e: unknown) => e instanceof MstrmndHttpError && e.status === 403 && /token/.test(e.message)
  );
  assert.equal(seen.url?.pathname, "/v1/workspace/drafts/d%201/approve");
  assert.equal((seen.init?.headers as Record<string, string>)["x-mstrmnd-approve"], "tok");
});
