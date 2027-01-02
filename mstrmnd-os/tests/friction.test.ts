import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ALLIANCE_PREFIX, assertOrdinaryMemoryKey } from "../agent/lib/alliance";
import {
  FRICTION_DAILY_CAP,
  FRICTION_PREFIX,
  FrictionCapError,
  coreRecords,
  fileFrictionStore,
  logFriction,
  parseBotLedger,
  parseSince,
  rankFriction,
  readFrictionEntries,
  type FrictionStore,
} from "../agent/lib/friction";

async function withStore(fn: (store: FrictionStore, dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "friction-test-"));
  try {
    await fn(fileFrictionStore(join(dir, "memory.json")), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const base = { category: "failed_run", topic_key: "stripe-webhook-timeout", summary: "Webhook handler timed out after retry" } as const;

test("friction_log writes a friction observation under __friction/ with the entry schema", async () => withStore(async (store) => {
  const res = await logFriction(store, "ws_a", { ...base, evidence_ref: "run_123" }, { source: "maestro", now: new Date("2027-01-02T10:00:00Z") });
  assert.equal(res.key, "__friction/stripe-webhook-timeout");
  assert.equal(res.count, 1);
  const row = await store.read("ws_a", res.key);
  assert.ok(row);
  assert.ok(row!.tags.includes("friction"));
  assert.ok(row!.tags.includes("untrusted"));
  const entry = JSON.parse(row!.content);
  for (const field of ["ts", "source", "category", "topic_key", "summary", "cost", "suggested_fix", "evidence_ref", "status", "fix_ref", "count", "last_seen"]) {
    assert.ok(field in entry, field);
  }
  assert.equal(entry.kind, "friction");
  assert.equal(entry.cost, "unknown");
  assert.equal(entry.status, "open");
  assert.equal(entry.source, "maestro");
  assert.equal(entry.untrusted, true);
}));

test("dedup: the same topic_key bumps count and last_seen instead of adding an entry", async () => withStore(async (store) => {
  await logFriction(store, "ws_a", base, { now: new Date("2027-01-01T10:00:00Z") });
  const second = await logFriction(store, "ws_a", { ...base, category: "retry", topic_key: "Stripe-Webhook-Timeout" }, { now: new Date("2027-01-02T10:00:00Z") });
  await logFriction(store, "ws_a", base, { now: new Date("2027-01-02T11:00:00Z") });
  assert.equal(second.deduped, true);
  const entries = await readFrictionEntries(store, "ws_a");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].count, 3);
  assert.equal(entries[0].ts, "2027-01-01T10:00:00.000Z");
  assert.equal(entries[0].last_seen, "2027-01-02T11:00:00.000Z");
  // Another workspace has its own ledger.
  await logFriction(store, "ws_b", base, { now: new Date("2027-01-02T11:00:00Z") });
  assert.equal((await readFrictionEntries(store, "ws_a"))[0].count, 3);
  assert.equal((await readFrictionEntries(store, "ws_b"))[0].count, 1);
}));

test("namespace guard: ordinary memory writes cannot write __friction/ (same guard as __alliance/)", () => {
  assert.throws(() => assertOrdinaryMemoryKey("__friction/stripe-webhook-timeout"), /friction/);
  assert.throws(() => assertOrdinaryMemoryKey("  __friction/x"), /friction/);
  assert.throws(() => assertOrdinaryMemoryKey("__FRICTION/x"), /friction/);
  assert.throws(() => assertOrdinaryMemoryKey("__friction/_daily-writes"), /friction/);
  assert.throws(() => assertOrdinaryMemoryKey(`${ALLIANCE_PREFIX}identity/maestro/1`), /Reserved/);
  assert.doesNotThrow(() => assertOrdinaryMemoryKey("learning/search"));
  assert.doesNotThrow(() => assertOrdinaryMemoryKey("notes/__friction/x"));
  for (const path of ["../agent/tools/memory_write.ts", "../agent/subagents/memory-keeper/tools/memory_write.ts", "../app/api/third-mind/route.ts"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.ok(source.includes("assertOrdinaryMemoryKey("), path);
    assert.ok(source.indexOf("assertOrdinaryMemoryKey(") < source.indexOf("thirdMind().write"), path);
  }
});

test("daily cap: 20 writes per workspace per UTC day, reset the next day", async () => withStore(async (store) => {
  const day = new Date("2027-01-02T08:00:00Z");
  for (let i = 0; i < FRICTION_DAILY_CAP; i++) {
    await logFriction(store, "ws_a", { ...base, topic_key: `topic-${i}` }, { now: day });
  }
  await assert.rejects(logFriction(store, "ws_a", { ...base, topic_key: "one-too-many" }, { now: day }), FrictionCapError);
  assert.equal((await readFrictionEntries(store, "ws_a")).length, FRICTION_DAILY_CAP);
  // Dedup bumps count as writes too.
  await assert.rejects(logFriction(store, "ws_a", { ...base, topic_key: "topic-0" }, { now: day }), /cap/);
  // Other workspace is unaffected.
  await logFriction(store, "ws_b", base, { now: day });
  // Next UTC day resets.
  await logFriction(store, "ws_a", { ...base, topic_key: "next-day" }, { now: new Date("2027-01-03T00:00:01Z") });
  assert.equal((await readFrictionEntries(store, "ws_a")).length, FRICTION_DAILY_CAP + 1);
}));

test("field bounds: over-long or malformed fields are rejected, unknown fields refused", async () => withStore(async (store) => {
  await assert.rejects(logFriction(store, "ws_a", { ...base, summary: "x".repeat(281) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, suggested_fix: "x".repeat(281) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, cost: "x".repeat(81) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, evidence_ref: "x".repeat(301) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, source: "x".repeat(81) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, topic_key: "a".repeat(81) }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, topic_key: "not a slug!" }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, topic_key: "_daily-writes" }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, category: "every_turn" }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, summary: "   " }));
  await assert.rejects(logFriction(store, "ws_a", { ...base, status: "resolved" }));
  await logFriction(store, "ws_a", { ...base, summary: "y".repeat(280), suggested_fix: "z".repeat(280) });
  assert.equal((await readFrictionEntries(store, "ws_a")).length, 1);
  // Rejected calls do not consume the daily cap.
  const cap = JSON.parse((await store.read("ws_a", `${FRICTION_PREFIX}_daily-writes`))!.content);
  assert.equal(cap.writes, 1);
}));

test("ranking and merge across both stores by topic_key, count x recency, corrections win ties", async () => withStore(async (store, dir) => {
  const now = new Date("2027-01-02T12:00:00Z");
  // Core: topic A seen 3 times, last seen today.
  for (let i = 0; i < 3; i++) await logFriction(store, "ws_a", { ...base, topic_key: "topic-a", summary: "A failed" }, { now });
  // Core: topic C, a correction, once, today.
  await logFriction(store, "ws_a", { category: "correction", topic_key: "topic-c", summary: "Human fixed C" }, { now });
  // Core: topic D, once, today (ties with C on score, but C is a correction).
  await logFriction(store, "ws_a", { category: "retry", topic_key: "topic-d", summary: "D retried" }, { now });
  // Core: old topic outside the 7d window.
  await logFriction(store, "ws_a", { ...base, topic_key: "topic-old" }, { now: new Date("2026-12-01T12:00:00Z") });

  const ledger = join(dir, "friction-ledger.jsonl");
  writeFileSync(ledger, [
    JSON.stringify({ ts: "2027-01-02T09:00:00Z", source: "rivet", category: "missing_tool", topic_key: "topic-a", summary: "A missing tool", status: "open" }),
    JSON.stringify({ ts: "2027-01-01T09:00:00Z", source: "beacon", category: "retry", topic_key: "topic-b", summary: "B retried", status: "open" }),
    JSON.stringify({ ts: "2027-01-02T09:30:00Z", source: "beacon", category: "retry", topic_key: "topic-b", summary: "B retried again", status: "open" }),
    JSON.stringify({ ts: "2027-01-02T09:40:00Z", source: "steward", category: "failed_run", topic_key: "topic-done", summary: "done", status: "resolved" }),
    "{not json",
    JSON.stringify({ ts: "2027-01-02T09:40:00Z", category: "nope", topic_key: "bad-category" }),
  ].join("\n") + "\n");

  const bot = parseBotLedger(readFileSync(ledger, "utf8"));
  assert.equal(bot.records.length, 4);
  assert.equal(bot.skipped, 2);

  const core = coreRecords(await readFrictionEntries(store, "ws_a"));
  const top = rankFriction([...core, ...bot.records], { now, sinceMs: parseSince("7d") });
  assert.deepEqual(top.map((t) => t.topic_key), ["topic-a", "topic-b", "topic-c", "topic-d"]);
  const a = top[0];
  assert.equal(a.count, 4, "3 core + 1 bot merged by topic_key");
  assert.deepEqual(a.stores, ["core", "bot"]);
  assert.equal(top[1].count, 2, "two bot lines for topic-b merge");
  assert.equal(top[2].correction, true);
  assert.equal(top[2].score, top[3].score, "tie on score");
  assert.ok(top.length <= 10);
}));

test("ranking returns at most 10 and ignores non-open topics", () => {
  const now = new Date("2027-01-02T12:00:00Z");
  const records = Array.from({ length: 14 }, (_, i) => ({
    store: "bot" as const, topic_key: `t-${i}`, category: "retry" as const, source: "bot", summary: "", suggested_fix: "", evidence_ref: "",
    status: "open" as const, count: i + 1, last_seen: now.toISOString(),
  }));
  records.push({ ...records[0], topic_key: "closed", status: "wontfix" as never, count: 99 });
  const top = rankFriction(records, { now });
  assert.equal(top.length, 10);
  assert.equal(top[0].topic_key, "t-13");
  assert.ok(!top.some((t) => t.topic_key === "closed"));
});

test("friction_log tool needs no approval prompt and Maestro instructions limit it to the four categories", () => {
  const tool = readFileSync(new URL("../agent/tools/friction_log.ts", import.meta.url), "utf8");
  assert.match(tool, /approval: never\(\)/);
  const instructions = readFileSync(new URL("../agent/instructions.md", import.meta.url), "utf8");
  assert.match(instructions, /friction_log/);
  for (const c of ["failed_run", "retry", "missing_tool", "correction"]) assert.ok(instructions.includes(c), c);
  assert.match(instructions, /never on every turn/);
});
