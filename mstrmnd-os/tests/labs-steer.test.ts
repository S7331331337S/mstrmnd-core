import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { APICallError, RetryError } from "ai";
import { LIMITS, PROVIDER_ERROR_MESSAGE, TIME_BUDGET_MESSAGE, acceptWrite, guardWriteIndex, isProviderError, runBadgeText, sameServedModel } from "../lib/labs/steer/protocol";
import { describeProviderError } from "../lib/labs/steer/provider-error";
import { decideSteer } from "../lib/labs/steer/flag-decision";
import { isSteerPublicPath } from "../lib/labs/steer/paths";
import { isPublicPath } from "../lib/proxy-paths";
import { createDailyCap, secondsToUtcMidnight } from "../lib/labs/steer/daily-cap";
import { keyValueRelay, localRuns, memoryKeyValue } from "../lib/labs/steer/relay";
import { INSTRUCTIONS, startRun } from "../lib/labs/steer/run";
import { handleGet, handlePost, type Deps } from "../lib/labs/steer/handle";
import type { SteerEvent } from "../lib/labs/steer/protocol";

const BRIEF = "Draft a client proposal outline for a boutique coffee roaster moving to subscriptions.";
const STEER = "Make it for a Shopify plant shop instead.";
const QUEUE = "Then write a three-line intro email to the client.";

type LanguageModelV4CallOptions = Parameters<MockLanguageModelV4["doStream"]>[0];
type StreamOf<T> = T extends ReadableStream<infer U> ? U : never;
type LanguageModelV4StreamPart = StreamOf<Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"]>;

// ---------- mock model: one section per forced tool step, text otherwise ----------

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
};

function rateLimitError() {
  return new APICallError({
    message: "Rate limit exceeded",
    url: "https://ai-gateway.vercel.sh/v1/ai/openai/gpt-4.1",
    requestBodyValues: { prompt: BRIEF },
    statusCode: 429,
    isRetryable: true,
    responseHeaders: {
      "retry-after": "2",
      "x-ratelimit-remaining": "0",
      "x-ratelimit-limit": "100",
      authorization: "Bearer super-secret-token",
    },
    responseBody: `secret body with ${BRIEF}`,
  });
}

function mockModel(opts: { failAtCall?: number; rateLimitFrom?: number; duplicateFirst?: boolean; missAt?: number; alwaysMiss?: boolean; doubleOnRetry?: boolean } = {}) {
  let call = 0;
  let revise = 0;
  let writes = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options: LanguageModelV4CallOptions) => {
      const n = call++;
      if (opts.failAtCall === n) throw new Error(`provider exploded while reading: ${BRIEF}`);
      if (opts.rateLimitFrom != null && n >= opts.rateLimitFrom) throw rateLimitError();
      const toolName = options.toolChoice?.type === "tool" ? options.toolChoice.toolName : undefined;
      const id = `call-${n}`;
      const miss = opts.alwaysMiss || opts.missAt === n;
      if (miss && toolName) {
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "stream-start", warnings: [] },
              { type: "text-start", id: `t${n}` },
              { type: "text-delta", id: `t${n}`, delta: "I'll write that in a moment." },
              { type: "text-end", id: `t${n}` },
              { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
            ] as LanguageModelV4StreamPart[],
            chunkDelayInMs: 5,
          }),
        };
      }
      let chunks: LanguageModelV4StreamPart[];
      if (toolName === "revise_section") {
        const idx = ++revise;
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id, toolName: "revise_section" },
          { type: "tool-input-delta", id, delta: `{"index":${idx},"title":"Revised ${idx}",` },
          { type: "tool-input-delta", id, delta: `"points":["Plant shop point"]}` },
          { type: "tool-input-end", id },
          {
            type: "tool-call",
            toolCallId: id,
            toolName: "revise_section",
            input: JSON.stringify({ index: idx, title: `Revised ${idx}`, points: ["Plant shop point"] }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
        ];
      } else if (toolName === "do_followup") {
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id, toolName: "do_followup" },
          { type: "tool-input-delta", id, delta: `{"text":"Follow-up ${n + 1}."}` },
          { type: "tool-input-end", id },
          {
            type: "tool-call",
            toolCallId: id,
            toolName: "do_followup",
            input: JSON.stringify({ text: `Follow-up ${n + 1}.` }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
        ];
      } else if (toolName === "write_wrapup") {
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id, toolName: "write_wrapup" },
          { type: "tool-input-delta", id, delta: `{"text":"Wrap-up ${n + 1}."}` },
          { type: "tool-input-end", id },
          {
            type: "tool-call",
            toolCallId: id,
            toolName: "write_wrapup",
            input: JSON.stringify({ text: `Wrap-up ${n + 1}.` }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
        ];
      } else if (toolName === "write_assumptions") {
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id, toolName: "write_assumptions" },
          { type: "tool-input-delta", id, delta: `{"items":["The shop is launching online first."]}` },
          { type: "tool-input-end", id },
          {
            type: "tool-call",
            toolCallId: id,
            toolName: "write_assumptions",
            input: JSON.stringify({ items: ["The shop is launching online first."] }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
        ];
      } else if (toolName === "write_section") {
        const w = ++writes;
        const title = opts.duplicateFirst && w <= 2 ? "Same Title" : `Section ${w}`;
        if (opts.doubleOnRetry && w === 1) {
          const id2 = `${id}-b`;
          chunks = [
            { type: "stream-start", warnings: [] },
            { type: "tool-input-start", id, toolName: "write_section" },
            { type: "tool-input-delta", id, delta: `{"title":"${title}",` },
            { type: "tool-input-delta", id, delta: `"points":["Point A","Point B"]}` },
            { type: "tool-input-end", id },
            { type: "tool-call", toolCallId: id, toolName: "write_section", input: JSON.stringify({ title, points: ["Point A", "Point B"] }) },
            { type: "tool-input-start", id: id2, toolName: "write_section" },
            { type: "tool-input-delta", id: id2, delta: `{"title":"${title} again",` },
            { type: "tool-input-delta", id: id2, delta: `"points":["Extra"]}` },
            { type: "tool-input-end", id: id2 },
            { type: "tool-call", toolCallId: id2, toolName: "write_section", input: JSON.stringify({ title: `${title} again`, points: ["Extra"] }) },
            { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
          ];
        } else {
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "tool-input-start", id, toolName: "write_section" },
          { type: "tool-input-delta", id, delta: `{"title":"${title}",` },
          { type: "tool-input-delta", id, delta: `"points":["Point A","Point B"]}` },
          { type: "tool-input-end", id },
          {
            type: "tool-call",
            toolCallId: id,
            toolName: "write_section",
            input: JSON.stringify({ title, points: ["Point A", "Point B"] }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
        ];
        }
      } else {
        chunks = [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: `t${n}` },
          { type: "text-delta", id: `t${n}`, delta: `Answer ${n + 1}.` },
          { type: "text-end", id: `t${n}` },
          { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
        ];
      }
      return { stream: simulateReadableStream({ chunks, chunkDelayInMs: 5 }) };
    },
  });
  return model;
}

const promptText = (o: LanguageModelV4CallOptions) => JSON.stringify(o.prompt);

async function readEvents(stream: ReadableStream<Uint8Array>, onEvent?: (e: SteerEvent) => void | Promise<void>) {
  const events: SteerEvent[] = [];
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      const e = JSON.parse(line) as SteerEvent;
      events.push(e);
      await onEvent?.(e);
    }
  }
  return events;
}

// ---------- flag ----------

test("flag: on in preview and dev, always off in production", () => {
  assert.equal(decideSteer({ vercelEnv: "preview", envOverride: undefined }), true);
  assert.equal(decideSteer({ vercelEnv: undefined, envOverride: undefined }), true);
  assert.equal(decideSteer({ vercelEnv: "development", envOverride: undefined }), true);
  assert.equal(decideSteer({ vercelEnv: "preview", envOverride: "0" }), false);
  assert.equal(decideSteer({ vercelEnv: "production", envOverride: undefined }), false);
  assert.equal(decideSteer({ vercelEnv: "production", envOverride: "1" }), false, "no production override");
});

test("flag off: page API returns 404 for GET and POST, before any model or cap work", async () => {
  let modelCalls = 0;
  const cap = createDailyCap({ globalLimit: 5, clientLimit: 5 });
  const deps: Deps = { enabled: () => false, cap, model: () => (modelCalls++, mockModel()), modelId: () => "mock" };
  const get = await handleGet(new Request("https://x.test/api/labs/steer"), deps);
  assert.equal(get.status, 404);
  const post = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "abcdefgh12", brief: BRIEF }) }),
    deps,
  );
  assert.equal(post.status, 404);
  assert.equal(modelCalls, 0);
  assert.equal(cap.peek("unknown").remainingToday, 5, "cap untouched");
});

// ---------- proxy ----------

test("proxy: only /labs/steer and its API skip sign-in, and only outside production", () => {
  for (const env of ["preview", "development", undefined]) {
    assert.equal(isSteerPublicPath("/labs/steer", env), true);
    assert.equal(isSteerPublicPath("/api/labs/steer", env), true);
    assert.equal(isSteerPublicPath("/api/labs/steer/anything", env), true);
    assert.equal(isSteerPublicPath("/labs", env), false);
    assert.equal(isSteerPublicPath("/labs/steering", env), false);
    assert.equal(isSteerPublicPath("/labs/brief-extractor", env), false);
    assert.equal(isSteerPublicPath("/api/labs/extract", env), false);
    assert.equal(isSteerPublicPath("/api/labs", env), false);
    assert.equal(isSteerPublicPath("/", env), false);
  }
  assert.equal(isSteerPublicPath("/labs/steer", "production"), false);
  assert.equal(isSteerPublicPath("/api/labs/steer", "production"), false);
  // The shared public list is unchanged: /labs is not public on its own.
  assert.equal(isPublicPath("/labs/steer"), false);
  assert.equal(isPublicPath("/api/labs/steer"), false);
});

test("proxy.ts wires the steer exemption before the session check", () => {
  const src = readFileSync(join(__dirname, "..", "proxy.ts"), "utf8");
  const exempt = src.indexOf("isSteerPublicPath(pathname, process.env.VERCEL_ENV)");
  const session = src.indexOf("readSessionCookie(req.headers");
  assert.ok(exempt > 0 && session > exempt);
});

// ---------- daily cap ----------

test("cap: per-client then global limits, Retry-After to UTC midnight, resets next day", () => {
  let now = new Date("2026-12-04T23:00:00Z");
  const cap = createDailyCap({ globalLimit: 3, clientLimit: 2, now: () => now });
  assert.deepEqual(cap.consume("1.1.1.1"), { ok: true, remainingToday: 1, dailyLimit: 2 });
  assert.equal(cap.consume("1.1.1.1").ok, true);
  const blocked = cap.consume("1.1.1.1");
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.scope, "client");
    assert.equal(blocked.retryAfterSeconds, 3600);
  }
  assert.equal(cap.consume("2.2.2.2").ok, true);
  const global = cap.consume("3.3.3.3");
  assert.equal(global.ok, false);
  if (!global.ok) assert.equal(global.scope, "global");
  now = new Date("2026-12-05T00:00:01Z");
  assert.equal(cap.consume("1.1.1.1").ok, true, "new UTC day");
  assert.equal(secondsToUtcMidnight(new Date("2026-12-04T23:59:30Z")), 60, "floor of 60s");
});

test("cap: route returns 429 + Retry-After and never touches the model once the cap is hit", async () => {
  let modelCalls = 0;
  const deps: Deps = {
    enabled: () => true,
    cap: createDailyCap({ globalLimit: 1, clientLimit: 1 }),
    model: () => (modelCalls++, mockModel()),
    modelId: () => "mock",
    paceMs: 0,
  };
  const post = (runId: string) =>
    handlePost(
      new Request("https://x.test/api/labs/steer", {
        method: "POST",
        headers: { "x-forwarded-for": "9.9.9.9" },
        body: JSON.stringify({ action: "start", runId, brief: BRIEF }),
      }),
      deps,
    );
  // Invalid input never counts against the cap.
  const bad = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "abcdefgh01", brief: "hi" }) }),
    deps,
  );
  assert.equal(bad.status, 400);
  const first = await post("abcdefgh02");
  assert.equal(first.status, 200);
  await readEvents(first.body!);
  assert.equal(modelCalls, 1);
  const second = await post("abcdefgh03");
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get("retry-after")) >= 60);
  const body = (await second.json()) as { error: string; message: string };
  assert.equal(body.error, "demo_limit");
  assert.equal(modelCalls, 1, "no model call after the cap");
});

test("route: cross-origin POSTs are refused", async () => {
  const deps: Deps = { enabled: () => true, cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }), model: () => mockModel(), modelId: () => "mock" };
  const res = await handlePost(
    new Request("https://x.test/api/labs/steer", {
      method: "POST",
      headers: { origin: "https://evil.test", host: "x.test" },
      body: JSON.stringify({ action: "start", runId: "abcdefgh04", brief: BRIEF }),
    }),
    deps,
  );
  assert.equal(res.status, 403);
});

// ---------- AI SDK steering, end to end with the pinned `ai` ----------

test("steer(): lands at the next step boundary, mid-run, without restarting", async () => {
  const model = mockModel();
  const runId = "steerrun01";
  let sent = false;
  const events = await readEvents(
    startRun({ runId, brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 40 }),
    (e) => {
      if (!sent && e.t === "section" && e.index === 1 && e.done) {
        sent = true;
        assert.equal(localRuns.get(runId)!.deliver({ id: "msg-steer-1", seq: 1, kind: "steer", text: STEER }), "ok");
      }
    },
  );
  const landed = events.find((e) => e.t === "landed");
  assert.ok(landed && landed.t === "landed", "steer landed");
  assert.equal(landed.kind, "steer");
  assert.equal(landed.via, "direct");
  assert.equal(landed.step, 2, "landed before the third section (step index 2)");
  // The model saw the steer from that step on, and not before.
  const calls = model.doStreamCalls;
  assert.equal(promptText(calls[1]).includes(STEER), false);
  assert.equal(promptText(calls[2]).includes(STEER), true);
  // One run: a single `run` event, sections keep counting up, the run finishes.
  assert.equal(events.filter((e) => e.t === "run").length, 1);
  const done = events.at(-1);
  assert.ok(done && done.t === "done");
  assert.equal(done.sections, 5);
  // The landed marker is streamed before the output of the step it landed in.
  const landedAt = events.indexOf(landed);
  const firstOfStep2 = events.findIndex((e) => e.t === "section" && e.step === 2);
  assert.ok(landedAt < firstOfStep2);
  assert.equal(localRuns.has(runId), false, "run unregistered at the end");
});

test("queue(): lands after the current section, then the outline continues", async () => {
  const model = mockModel();
  const runId = "queuerun01";
  let sent = false;
  const events = await readEvents(
    startRun({ runId, brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 20 }),
    (e) => {
      if (!sent && e.t === "section" && e.index === 0 && e.done) {
        sent = true;
        localRuns.get(runId)!.deliver({ id: "msg-queue-1", seq: 1, kind: "queue", text: QUEUE });
      }
    },
  );
  const landed = events.find((e) => e.t === "landed");
  assert.ok(landed && landed.t === "landed");
  assert.equal(landed.kind, "queue");
  assert.equal(landed.via, "direct");
  assert.equal(landed.step, 1, "lands in the step after the current section");
  const calls = model.doStreamCalls;
  assert.equal(promptText(calls[0]).includes(QUEUE), false);
  assert.equal(promptText(calls[1]).includes(QUEUE), true);
  assert.ok(events.some((e) => e.t === "text" && e.step === 1), "follow-up streamed in that step");
  assert.ok(events.some((e) => e.t === "step" && e.phase === "followup" && e.step === 1));
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done");
  assert.equal(done.sections, LIMITS.sections);
});

test("relay: a steer that reaches another instance is picked up by the run", async () => {
  const relay = keyValueRelay(((kv) => () => kv)(memoryKeyValue()));
  const model = mockModel();
  const runId = "relayrun01";
  let sent = false;
  const events = await readEvents(
    startRun({ runId, brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 120, relay, relayPollMs: 20 }),
    async (e) => {
      if (!sent && e.t === "section" && e.index === 0 && e.done) {
        sent = true;
        assert.equal(await relay.isAlive(runId), true);
        await relay.put(runId, 1, { id: "msg-relay-1", kind: "steer", text: STEER });
      }
    },
  );
  const landed = events.find((e) => e.t === "landed");
  assert.ok(landed && landed.t === "landed" && landed.kind === "steer");
  assert.equal(landed.via, "relay");
  assert.equal(await relay.isAlive(runId), false, "alive marker removed at the end");
  assert.equal(await relay.take(runId, 1), null, "message deleted after pickup");
});

test("messages: per-run steer limit, finished runs answer 409", async () => {
  const deps: Deps = {
    enabled: () => true,
    cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }),
    model: () => mockModel(),
    modelId: () => "mock",
    paceMs: 60,
  };
  const msg = (runId: string, seq: number) =>
    handlePost(
      new Request("https://x.test/api/labs/steer", {
        method: "POST",
        body: JSON.stringify({ action: "message", runId, id: `msg-${runId}-${seq}`, seq, kind: "steer", text: STEER }),
      }),
      deps,
    );
  const start = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "limitrun01", brief: BRIEF }) }),
    deps,
  );
  const statuses: number[] = [];
  let fired = false;
  await readEvents(start.body!, async (e) => {
    if (!fired && e.t === "section" && e.done) {
      fired = true;
      for (let i = 1; i <= 4; i++) statuses.push((await msg("limitrun01", i)).status);
    }
  });
  assert.deepEqual(statuses, [202, 202, 202, 429]);
  assert.equal((await msg("limitrun01", 5)).status, 409);
});

// ---------- privacy: no logging of prompt text ----------

test("no-log: brief, steers and model errors never reach logs; only an error class name does", async () => {
  const captured: string[] = [];
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  for (const k of Object.keys(original) as Array<keyof typeof original>) {
    console[k] = (...args: unknown[]) => void captured.push(args.map(String).join(" "));
  }
  const logged: string[] = [];
  try {
    const deps: Deps = {
      enabled: () => true,
      cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }),
      model: () => mockModel({ failAtCall: 2 }),
      modelId: () => "mock",
      paceMs: 30,
      logError: (kind) => {
        logged.push(kind);
        console.warn(`[labs/steer] failed: ${kind}`);
      },
    };
    const start = await handlePost(
      new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "logrun0001", brief: BRIEF }) }),
      deps,
    );
    let sent = false;
    const events = await readEvents(start.body!, async (e) => {
      if (!sent && e.t === "section" && e.done) {
        sent = true;
        await handlePost(
          new Request("https://x.test/api/labs/steer", {
            method: "POST",
            body: JSON.stringify({ action: "message", runId: "logrun0001", id: "msg-log-1", seq: 1, kind: "steer", text: STEER }),
          }),
          deps,
        );
      }
    });
    const error = events.find((e) => e.t === "error");
    assert.ok(error && error.t === "error");
    assert.equal(error.message.includes(BRIEF), false, "error event doesn't echo the brief");
  } finally {
    Object.assign(console, original);
  }
  assert.ok(logged.length >= 1);
  for (const kind of logged) assert.match(kind, /^[A-Za-z_]+$/, "class name only");
  const all = captured.join("\n");
  for (const secret of [BRIEF, STEER, "coffee roaster", "plant shop", "provider exploded"]) {
    assert.equal(all.includes(secret), false, `logs must not contain: ${secret}`);
  }
});

test("no-log: Labs steer source has no console calls except the fixed error-class line", () => {
  const root = join(__dirname, "..");
  const files = [
    ...readdirSync(join(root, "lib/labs/steer")).map((f) => join(root, "lib/labs/steer", f)),
    join(root, "app/api/labs/steer/route.ts"),
  ];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const calls = src.match(/console\.\w+\([^)]*\)/g) ?? [];
    const allowed = new Set([
      "console.warn(`[labs/steer] failed: ${kind}`)",
      "console.warn(`[labs/steer] served: ${model}`)",
      "console.warn(`[labs/steer] provider: ${detail}`)",
    ]);
    for (const c of calls) assert.ok(allowed.has(c), `${f}: ${c}`);
  }
});

test("instructions forbid invented figures and clarifying questions, and the model call receives those rules", async () => {
  assert.match(INSTRUCTIONS, /\[target TBD\]/);
  assert.match(INSTRUCTIONS, /\[TBD\]/);
  assert.match(INSTRUCTIONS, /Never invent metrics, percentages, prices, dates/);
  assert.match(INSTRUCTIONS, /Never ask the user questions/);
  assert.match(INSTRUCTIONS, /write_assumptions/);
  const model = mockModel();
  const events = await readEvents(startRun({ runId: "instrun001", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 0 }));
  assert.ok(events.some((e) => e.t === "done"));
  const blob = JSON.stringify(model.doStreamCalls[0]);
  assert.match(blob, /\[target TBD\]/);
  assert.match(blob, /Never invent metrics/);
  assert.match(blob, /Never ask the user questions/);
  assert.ok(events.some((e) => e.t === "assumptions"));
});

test("after a steer lands, earlier sections can be revised in the same run", async () => {
  const model = mockModel();
  const runId = "reviserun01";
  let steered = false;
  let revised = false;
  const events = await readEvents(
    startRun({ runId, brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 30 }),
    (e) => {
      if (!steered && e.t === "section" && e.index === 1 && e.done) {
        steered = true;
        assert.equal(localRuns.get(runId)!.deliver({ id: "msg-rev-steer", seq: 1, kind: "steer", text: STEER }), "ok");
      }
      if (!revised && e.t === "stale") {
        revised = true;
        assert.equal(e.upToIndex, 1);
        assert.equal(localRuns.get(runId)!.requestRevise(), "ok");
      }
    },
  );
  assert.ok(events.some((e) => e.t === "stale" && e.upToIndex === 1));
  assert.ok(events.some((e) => e.t === "revising" && e.indices[0] === 0 && e.indices[1] === 1));
  const revisedSections = events.filter((e) => e.t === "section" && e.revised && e.done);
  assert.equal(revisedSections.length, 2);
  assert.deepEqual(revisedSections.map((e) => e.t === "section" && e.index), [0, 1]);
  assert.ok(events.some((e) => e.t === "done"));
});

test("revise follow-up after the run ends counts against the cap and never runs when the cap is hit", async () => {
  const cap = createDailyCap({ globalLimit: 1, clientLimit: 1 });
  const deps: Deps = { enabled: () => true, cap, model: () => mockModel(), modelId: () => "mock", paceMs: 0 };
  const start = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "followup01", brief: BRIEF }) }),
    deps,
  );
  assert.equal(start.status, 200);
  await readEvents(start.body!);
  const again = await handlePost(
    new Request("https://x.test/api/labs/steer", {
      method: "POST",
      body: JSON.stringify({
        action: "revise",
        runId: "followup01",
        brief: BRIEF,
        steer: STEER,
        sections: [{ index: 0, title: "Old", points: ["A"] }],
      }),
    }),
    deps,
  );
  assert.equal(again.status, 429);
  assert.ok(Number(again.headers.get("retry-after")) >= 60);
});

test("preview hook: force-relay delivers via the relay and the steer still lands", async () => {
  const { keyValueRelay: kvRelay, memoryKeyValue } = await import("../lib/labs/steer/relay");
  const relay = kvRelay(((store) => () => store)(memoryKeyValue()));
  const deps: Deps = {
    enabled: () => true,
    cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }),
    model: () => mockModel(),
    modelId: () => "mock",
    paceMs: 80,
    relay,
    relayPollMs: 20,
    allowTestHooks: () => true,
  };
  const start = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "forcerelay1", brief: BRIEF }) }),
    deps,
  );
  let via: string | undefined;
  const events = await readEvents(start.body!, async (e) => {
    if (via || e.t !== "section" || !e.done) return;
    const res = await handlePost(
      new Request("https://x.test/api/labs/steer", {
        method: "POST",
        headers: { "x-labs-steer-force-relay": "1" },
        body: JSON.stringify({ action: "message", runId: "forcerelay1", id: "msg-force-relay", seq: 1, kind: "steer", text: STEER }),
      }),
      deps,
    );
    assert.equal(res.status, 202);
    via = ((await res.json()) as { via: string }).via;
  });
  assert.equal(via, "relay");
  assert.ok(events.some((e) => e.t === "landed" && e.id === "msg-force-relay"));
});

test("preview hook: force-missed marks the steer missed without delivering it", async () => {
  const deps: Deps = {
    enabled: () => true,
    cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }),
    model: () => mockModel(),
    modelId: () => "mock",
    paceMs: 60,
    allowTestHooks: () => true,
  };
  const start = await handlePost(
    new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "forcemiss01", brief: BRIEF }) }),
    deps,
  );
  let missedStatus: number | undefined;
  const events = await readEvents(start.body!, async (e) => {
    if (missedStatus !== undefined || e.t !== "section" || !e.done) return;
    const res = await handlePost(
      new Request("https://x.test/api/labs/steer", {
        method: "POST",
        headers: { "x-labs-steer-force-missed": "1" },
        body: JSON.stringify({ action: "message", runId: "forcemiss01", id: "msg-force-miss", seq: 1, kind: "steer", text: STEER }),
      }),
      deps,
    );
    missedStatus = res.status;
    const body = (await res.json()) as { missed?: boolean };
    assert.equal(body.missed, true);
  });
  assert.equal(missedStatus, 202);
  const missed = events.find((e) => e.t === "missed" && e.id === "msg-force-miss");
  assert.ok(missed && missed.t === "missed");
  assert.equal(missed.reason, "expired");
  assert.equal(events.some((e) => e.t === "landed" && e.id === "msg-force-miss"), false);
});

test("preview hooks are ignored in production even if allowTestHooks is true", async () => {
  const prev = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "production";
  try {
    const deps: Deps = {
      enabled: () => true,
      cap: createDailyCap({ globalLimit: 5, clientLimit: 5 }),
      model: () => mockModel(),
      modelId: () => "mock",
      paceMs: 40,
      allowTestHooks: () => true,
    };
    const start = await handlePost(
      new Request("https://x.test/api/labs/steer", { method: "POST", body: JSON.stringify({ action: "start", runId: "prodhook01", brief: BRIEF }) }),
      deps,
    );
    let via: string | undefined;
    const events = await readEvents(start.body!, async (e) => {
      if (via || e.t !== "section" || !e.done) return;
      const res = await handlePost(
        new Request("https://x.test/api/labs/steer", {
          method: "POST",
          headers: { "x-labs-steer-force-relay": "1", "x-labs-steer-force-missed": "1" },
          body: JSON.stringify({ action: "message", runId: "prodhook01", id: "msg-prod-hook", seq: 1, kind: "steer", text: STEER }),
        }),
        deps,
      );
      const body = (await res.json()) as { via?: string; missed?: boolean };
      via = body.via;
      assert.equal(body.missed, undefined);
    });
    assert.equal(via, "direct");
    assert.ok(events.some((e) => e.t === "landed" && e.id === "msg-prod-hook"));
  } finally {
    if (prev === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prev;
  }
});

test("acceptWrite: cap and no duplicate titles", () => {
  const first = acceptWrite("Goals", []);
  assert.equal(first.ok, true);
  const titles = first.ok ? [first.title] : [];
  const dup = acceptWrite("  goals  ", titles);
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.reason, "duplicate");
  const filled = ["A", "B", "C", "D", "E"];
  const cap = acceptWrite("F", filled, 5);
  assert.equal(cap.ok, false);
  if (!cap.ok) assert.equal(cap.reason, "cap");
});

test("a run writes at most the planned sections, with unique titles, one assumptions list, and one wrap-up at the end", async () => {
  const model = mockModel();
  const events = await readEvents(startRun({ runId: "caprun0001", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 0 }));
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done");
  assert.ok(done.sections <= LIMITS.sections);
  assert.equal(done.sections, LIMITS.sections);
  const written = events.filter((e) => e.t === "section" && e.done && !e.revised && !e.discarded);
  assert.equal(written.length, LIMITS.sections);
  const titles = written.map((e) => (e.t === "section" ? e.title.toLowerCase() : ""));
  assert.equal(new Set(titles).size, titles.length, "no duplicate titles");
  const wrapups = events.filter((e) => e.t === "step" && e.phase === "wrapup");
  assert.equal(wrapups.length, 1, "exactly one wrap-up");
  const lastStep = Math.max(...events.filter((e) => e.t === "step").map((e) => e.step));
  assert.equal(wrapups[0] && wrapups[0].t === "step" && wrapups[0].step, lastStep, "wrap-up is the final step");
  assert.ok(events.some((e) => e.t === "assumptions"));
  const phases = events.filter((e) => e.t === "step").map((e) => (e.t === "step" ? e.phase : undefined));
  const wrapIdx = phases.lastIndexOf("wrapup");
  assert.ok(wrapIdx >= 0 && phases.slice(0, wrapIdx).every((p) => p !== "wrapup"));
});

test("duplicate section titles are discarded and the run still fills the planned outline", async () => {
  const model = mockModel({ duplicateFirst: true });
  const events = await readEvents(startRun({ runId: "duprun0001", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 0 }));
  const written = events.filter((e) => e.t === "section" && e.done && !e.revised && !e.discarded);
  assert.equal(written.length, LIMITS.sections);
  const titles = written.map((e) => (e.t === "section" ? e.title.toLowerCase() : ""));
  assert.equal(new Set(titles).size, titles.length);
  assert.ok(events.some((e) => e.t === "section" && e.discarded));
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done" && done.sections === LIMITS.sections);
});

test("guardWriteIndex: a retry may only fill the next unwritten slot", () => {
  assert.equal(guardWriteIndex(0, 0), true);
  assert.equal(guardWriteIndex(0, 1), false);
  assert.equal(guardWriteIndex(1, 1), true);
  assert.equal(guardWriteIndex(1, 0), false);
  assert.equal(guardWriteIndex(2, 1), false);
});

test("a missed forced tool is retried once, then the outline finishes", async () => {
  const model = mockModel({ missAt: 0 });
  const events = await readEvents(startRun({ runId: "retryrun01", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 0 }));
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done");
  assert.equal(done.sections, LIMITS.sections);
  assert.equal(done.retries, 1);
  const written = events.filter((e) => e.t === "section" && e.done && !e.revised && !e.discarded);
  assert.equal(written.length, LIMITS.sections);
  const indexes = written.map((e) => (e.t === "section" ? e.index : -1));
  assert.deepEqual(indexes, [0, 1, 2, 3, 4]);
  assert.ok(events.some((e) => e.t === "step" && e.phase === "wrapup"));
  assert.equal(events.filter((e) => e.t === "error").length, 0);
});

test("a retry cannot accept the same section index twice or duplicate a pin", async () => {
  const model = mockModel({ missAt: 0, doubleOnRetry: true });
  const events = await readEvents(startRun({ runId: "retrydup01", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 0 }));
  const written = events.filter((e) => e.t === "section" && e.done && !e.revised && !e.discarded);
  assert.equal(written.length, LIMITS.sections);
  const indexes = written.map((e) => (e.t === "section" ? e.index : -1));
  assert.equal(new Set(indexes).size, indexes.length, "no duplicate section indexes");
  assert.ok(events.some((e) => e.t === "section" && e.discarded), "the extra write on retry is discarded");
  const landed = events.filter((e) => e.t === "landed");
  const ids = landed.map((e) => (e.t === "landed" ? e.id : ""));
  assert.equal(new Set(ids).size, ids.length, "no duplicate pins");
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done" && done.sections === LIMITS.sections);
  assert.equal(done.t === "done" && done.retries, 1);
});

test("a retry does not mark an in-flight queue as missed, and the pin still lands", async () => {
  const model = mockModel({ missAt: 1 });
  const runId = "retryqpin01";
  let sent = false;
  const events = await readEvents(
    startRun({ runId, brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 20 }),
    (e) => {
      if (!sent && e.t === "section" && e.index === 0 && e.done) {
        sent = true;
        localRuns.get(runId)!.deliver({ id: "msg-retry-q", seq: 1, kind: "queue", text: QUEUE });
      }
    },
  );
  const missed = events.filter((e) => e.t === "missed");
  assert.equal(missed.length, 0, "a retried generation must not mark the queue missed");
  const landed = events.filter((e) => e.t === "landed" && e.id === "msg-retry-q");
  assert.equal(landed.length, 1, "the queued follow-up still lands once");
  assert.equal(landed[0].t === "landed" && landed[0].kind, "queue");
  const done = events.find((e) => e.t === "done");
  assert.ok(done && done.t === "done");
  assert.equal(done.sections, LIMITS.sections);
  assert.equal(done.retries, 1);
  assert.equal(events.filter((e) => e.t === "error").length, 0);
});

test("sameServedModel: dated snapshots match, a different model does not", () => {
  assert.equal(sameServedModel("anthropic/claude-sonnet-4.5", "anthropic/claude-sonnet-4.5"), true);
  assert.equal(sameServedModel("anthropic/claude-sonnet-4.5", "anthropic/claude-sonnet-4.5-20250929"), true);
  assert.equal(sameServedModel("anthropic/claude-sonnet-4.5", "claude-sonnet-4.5"), true);
  assert.equal(sameServedModel("anthropic/claude-sonnet-4.5", "openai/gpt-5-mini"), false);
  assert.equal(sameServedModel("anthropic/claude-sonnet-4.5", "openai/gpt-oss-120b"), false);
});

test("a mismatched served model stops the run and never finishes", async () => {
  const base = mockModel();
  const model = new MockLanguageModelV4({
    modelId: "openai/gpt-5-mini",
    doStream: (options) => base.doStream(options),
  });
  const events = await readEvents(startRun({ runId: "mismatch01", brief: BRIEF, model, modelId: "anthropic/claude-sonnet-4.5", remainingToday: 1, paceMs: 0 }));
  const error = events.find((e) => e.t === "error");
  assert.ok(error && error.t === "error");
  assert.match(error.message, /openai\/gpt-5-mini/);
  assert.match(error.message, /anthropic\/claude-sonnet-4.5/);
  assert.equal(events.some((e) => e.t === "done"), false);
});

test("a run that hits the time budget never finishes and the badge says it ran out of time", async () => {
  const model = mockModel();
  const events = await readEvents(
    startRun({ runId: "timeout001", brief: BRIEF, model, modelId: "mock", remainingToday: 1, paceMs: 80, timeoutMs: 40 }),
  );
  const error = events.find((e) => e.t === "error");
  assert.ok(error && error.t === "error");
  assert.equal(error.message, TIME_BUDGET_MESSAGE);
  assert.equal(events.some((e) => e.t === "done"), false);
  const badge = runBadgeText("error", error.message);
  assert.equal(badge, "Ran out of time");
  assert.notEqual(badge, "Finished");
  assert.equal(runBadgeText("done"), "Finished");
});

test("describeProviderError logs status, retry-after and rate-limit headers, and redacts secrets", () => {
  const last = rateLimitError();
  const err = new RetryError({
    message: "Failed after 2 retries with last error: Rate limit exceeded",
    reason: "maxRetriesExceeded",
    errors: [last, last],
  });
  const detail = describeProviderError(err);
  assert.match(detail, /reason=maxRetriesExceeded/);
  assert.match(detail, /status=429/);
  assert.match(detail, /retry-after=2/);
  assert.match(detail, /x-ratelimit-remaining=0/);
  assert.equal(detail.includes("super-secret-token"), false);
  assert.equal(detail.includes("Bearer super"), false);
  assert.equal(detail.includes(BRIEF), false);
  assert.equal(detail.includes("ai-gateway.vercel.sh"), false);
  assert.equal(detail.includes("secret body"), false);
});

test("when provider retries run out, the run fails clearly, keeps written sections, and never finishes", async () => {
  const logged: string[] = [];
  const events = await readEvents(
    startRun({
      runId: "provfail01",
      brief: BRIEF,
      model: mockModel({ rateLimitFrom: 1 }),
      modelId: "mock",
      remainingToday: 1,
      paceMs: 0,
      maxRetries: 1,
      logError: (kind) => logged.push(`failed:${kind}`),
      logProvider: (detail) => logged.push(`provider:${detail}`),
    }),
  );
  const sections = events.filter((e) => e.t === "section" && e.done && !e.discarded);
  assert.ok(sections.length >= 1, "keeps the section already written");
  const error = events.find((e) => e.t === "error");
  assert.ok(error && error.t === "error");
  assert.equal(error.message, PROVIDER_ERROR_MESSAGE);
  assert.equal(events.some((e) => e.t === "done"), false);
  const badge = runBadgeText("error", error.message);
  assert.equal(badge, "Provider error");
  assert.notEqual(badge, "Finished");
  assert.equal(isProviderError(error.message), true);
  assert.equal(error.message.includes(BRIEF), false);
  const providerLine = logged.find((l) => l.startsWith("provider:"));
  assert.ok(providerLine, "logs a redacted provider line");
  assert.match(providerLine, /status=429/);
  assert.match(providerLine, /retry-after=2/);
  assert.equal(providerLine.includes(BRIEF), false);
  assert.equal(providerLine.includes("super-secret-token"), false);
});

test("forceProviderError after the first section is a failed run, never finished", async () => {
  const events = await readEvents(
    startRun({
      runId: "provhook01",
      brief: BRIEF,
      model: mockModel(),
      modelId: "mock",
      remainingToday: 1,
      paceMs: 0,
      forceProviderError: true,
    }),
  );
  const sections = events.filter((e) => e.t === "section" && e.done && !e.discarded);
  assert.ok(sections.length >= 1);
  const error = events.find((e) => e.t === "error");
  assert.ok(error && error.t === "error");
  assert.equal(error.message, PROVIDER_ERROR_MESSAGE);
  assert.equal(events.some((e) => e.t === "done"), false);
  assert.equal(runBadgeText("error", error.message), "Provider error");
  assert.notEqual(runBadgeText("error", error.message), "Finished");
});
