import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decideBriefExtractor } from "../lib/labs/flag-decision";
import { isLabsPublicPath } from "../lib/labs/labs-paths";
import { isPublicPath } from "../lib/proxy-paths";
import { createDailyCap, type CountStore } from "../lib/labs/daily-cap";
import { handleGet, handlePost, type Deps } from "../lib/labs/handle-extract";
import { normalizeAnswers } from "../lib/labs/extract";
import { parseBudget, parseDeadlines, formatDeadline, toMarkdown, toSentenceCase, ProposalSchema } from "../lib/labs/brief-schema";
import { FALLBACK_CAP_RESET_COPY, formatCapResetCopy, withoutResetClause } from "../lib/labs/cap-reset-copy";

// ---------- flag + proxy exemption ----------
test("flag: on in preview/dev, off in production with no override", () => {
  assert.equal(decideBriefExtractor({ vercelEnv: "preview", envOverride: undefined }), true);
  assert.equal(decideBriefExtractor({ vercelEnv: undefined, envOverride: undefined }), true);
  assert.equal(decideBriefExtractor({ vercelEnv: "preview", envOverride: "0" }), false);
  assert.equal(decideBriefExtractor({ vercelEnv: "production", envOverride: undefined }), false);
  assert.equal(decideBriefExtractor({ vercelEnv: "production", envOverride: "1" }), false);
});

test("proxy: labs paths skip sign-in in preview only, and only those paths", () => {
  for (const p of ["/labs/brief-extractor", "/api/labs/extract", "/samples/labs-brief-1-northwind.txt"]) {
    assert.equal(isLabsPublicPath(p, "preview"), true, p);
    assert.equal(isLabsPublicPath(p, undefined), true, p);
    assert.equal(isLabsPublicPath(p, "production"), false, p);
  }
  for (const p of ["/labs", "/labs/other", "/api/labs", "/api/labs/other", "/samples/other.txt", "/plugins", "/"]) {
    assert.equal(isLabsPublicPath(p, "preview"), false, p);
  }
  // The shared public list is untouched.
  assert.equal(isPublicPath("/labs/brief-extractor"), false);
});

// ---------- daily cap ----------
const at = (iso: string) => () => new Date(iso);

test("cap: global limit is enforced, then resets the next UTC day", async () => {
  let now = "2026-12-01T10:00:00Z";
  const cap = createDailyCap({ globalLimit: 3, clientLimit: 99, now: () => new Date(now) });
  for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) assert.equal((await cap.consume(ip)).ok, true);
  const denied = await cap.consume("4.4.4.4");
  assert.equal(denied.ok, false);
  assert.equal(denied.ok === false && denied.scope, "global");
  now = "2026-12-02T00:00:01Z";
  assert.equal((await cap.consume("4.4.4.4")).ok, true);
});

test("cap: per-client limit is enforced without burning the global count", async () => {
  const cap = createDailyCap({ globalLimit: 100, clientLimit: 2, now: at("2026-12-01T10:00:00Z") });
  assert.equal((await cap.consume("9.9.9.9")).ok, true);
  assert.equal((await cap.consume("9.9.9.9")).ok, true);
  const denied = await cap.consume("9.9.9.9");
  assert.equal(denied.ok === false && denied.scope, "client");
  assert.equal((await cap.peek("8.8.8.8")).remainingToday, 2);
  assert.equal((await cap.consume("8.8.8.8")).ok, true);
});

test("cap: shared store counts across instances; a store outage falls back to memory", async () => {
  const shared = new Map<string, number>();
  const store: CountStore = {
    async get(k) {
      return shared.get(k);
    },
    async set(k, v) {
      shared.set(k, v);
    },
  };
  const a = createDailyCap({ globalLimit: 2, clientLimit: 99, store, now: at("2026-12-01T10:00:00Z") });
  const b = createDailyCap({ globalLimit: 2, clientLimit: 99, store, now: at("2026-12-01T10:00:00Z") });
  assert.equal((await a.consume("1.1.1.1")).ok, true);
  assert.equal((await b.consume("2.2.2.2")).ok, true);
  assert.equal((await a.consume("3.3.3.3")).ok, false); // b's count is visible to a

  const broken: CountStore = {
    async get() {
      throw new Error("down");
    },
    async set() {
      throw new Error("down");
    },
  };
  const c = createDailyCap({ globalLimit: 1, clientLimit: 99, store: broken, now: at("2026-12-01T10:00:00Z") });
  assert.equal((await c.consume("1.1.1.1")).ok, true);
  assert.equal((await c.consume("1.1.1.1")).ok, false); // memory still enforces
});

// ---------- handler ----------
const RAW = {
  client: { value: "Northwind Outfitters", confidence: 0.97 },
  goals: { value: ["Faster mobile pages", "Product finder", "Faster mobile pages"], confidence: 0.9 },
  budget: { value: "between $60k and $85k all-in", confidence: 0.8 },
  deadlines: { value: ["Design sign-off January 20", "Live by March 14"], confidence: 0.9 },
  brief_date: { value: "December 4, 2026" },
  stack_hints: { value: ["Shopify", "Next.js"], confidence: 0.9 },
  stakeholders: { value: ["Dana Whitfield, Head of Ecommerce"], confidence: 0.9 },
  risks: { value: ["ERP only exports nightly CSV"], confidence: 0.4 },
  open_questions: { value: null },
};

function deps(over: Partial<Deps> & { limit?: number } = {}) {
  let calls = 0;
  const logged: string[] = [];
  const d: Deps = {
    enabled: () => true,
    cap: createDailyCap({ globalLimit: over.limit ?? 100, clientLimit: 100, now: at("2026-12-01T10:00:00Z") }),
    extractor: async () => {
      calls++;
      return { inputTokens: 300, outputTokens: 80, totalTokens: 380, raw: RAW as never };
    },
    modelId: () => "scaledown/extract-1",
    logError: (k) => logged.push(k),
    ...over,
  };
  return { d, calls: () => calls, logged };
}

const TEXT = "Hi, we are Northwind and want a new store. Budget is $60k to $85k. Launch March 14.";
const jsonReq = (text: string, headers: Record<string, string> = {}) =>
  new Request("http://x.test/api/labs/extract", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "7.7.7.7", ...headers },
    body: JSON.stringify({ text }),
  });
const fileReq = (bytes: Uint8Array | string, name: string, type: string) => {
  const form = new FormData();
  form.set("file", new File([bytes as BlobPart], name, { type }));
  return new Request("http://x.test/api/labs/extract", { method: "POST", body: form, headers: { "x-forwarded-for": "7.7.7.7" } });
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7\n% fake");

test("handler: flag off means 404 for GET and POST", async () => {
  const { d, calls } = deps({ enabled: () => false });
  assert.equal((await handlePost(jsonReq(TEXT), d)).status, 404);
  assert.equal((await handleGet(jsonReq(TEXT), d)).status, 404);
  assert.equal(calls(), 0);
});

test("handler: text, png and pdf all return a schema-valid proposal", async () => {
  for (const req of [jsonReq(TEXT), fileReq(PNG, "a.png", "image/png"), fileReq(PDF, "a.pdf", "application/pdf"), fileReq(TEXT, "a.txt", "text/plain")]) {
    const { d } = deps();
    const res = await handlePost(req, d);
    assert.equal(res.status, 200);
    const body = await res.json();
    ProposalSchema.parse(body.proposal);
    assert.equal(body.proposal.client, "Northwind Outfitters");
    assert.deepEqual(body.proposal.goals, ["Faster mobile pages", "Product finder"]); // deduped
    assert.deepEqual(body.proposal.budget, { min: 60000, max: 85000, currency: "USD" });
    assert.equal(body.confidence.risks, 0.4);
    assert.equal(body.model, "scaledown/extract-1");
    assert.equal(body.demo.remainingToday, 99);
  }
});

test("handler: wrong type, spoofed type, oversize and short text are 4xx and never count against the cap", async () => {
  const { d, calls } = deps({ limit: 1 });
  const big = new Uint8Array(5 * 1024 * 1024 + 1);
  const cases: Array<[Request, number, string]> = [
    [fileReq("hello", "a.exe", "application/x-msdownload"), 415, "unsupported_type"],
    [fileReq(PDF, "a.png", "image/png"), 415, "unsupported_type"], // PDF bytes claiming PNG
    [fileReq(big, "a.png", "image/png"), 413, "too_large"],
    [jsonReq("short"), 400, "too_short"],
    [jsonReq("x".repeat(20_001)), 413, "too_long"],
  ];
  for (const [req, status, code] of cases) {
    const res = await handlePost(req, d);
    assert.equal(res.status, status, code);
    const body = await res.json();
    assert.equal(body.error, code);
    assert.ok(typeof body.message === "string" && body.message.length > 10);
  }
  assert.equal(calls(), 0);
  assert.equal((await handlePost(jsonReq(TEXT), d)).status, 200); // limit of 1 still intact
});

test("handler: DAILY CAP, the request after the limit gets 429 with Retry-After and never reaches the model", async () => {
  const { d, calls } = deps({ limit: 3 });
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) statuses.push((await handlePost(jsonReq(TEXT), d)).status);
  assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  assert.equal(calls(), 3);
  const res = await handlePost(jsonReq(TEXT), d);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, "demo_limit");
  assert.ok(Number(res.headers.get("retry-after")) > 0);
  assert.equal((await handleGet(jsonReq(TEXT), d).then((r) => r.json())).remainingToday, 0);
});

test("handler: nothing found is a clear 422; model failure is a generic 502 with only an error name logged", async () => {
  const empty = deps({
    extractor: async () => ({ raw: Object.fromEntries(Object.keys(RAW).map((k) => [k, { value: null }])) as never }),
  });
  const r1 = await handlePost(jsonReq(TEXT), empty.d);
  assert.equal(r1.status, 422);

  const secret = "SECRET-CLIENT-BRIEF-TEXT-0451";
  const spy: unknown[][] = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  console.log = console.warn = console.error = console.info = (...a: unknown[]) => void spy.push(a);
  try {
    const failing = deps({
      extractor: async () => {
        throw new Error(`upstream echoed: ${secret}`);
      },
    });
    const r2 = await handlePost(jsonReq(`${TEXT} ${secret}`), failing.d);
    assert.equal(r2.status, 502);
    const body = JSON.stringify(await r2.json());
    assert.ok(!body.includes(secret));
    assert.deepEqual(failing.logged, ["Error"]); // class name only
  } finally {
    Object.assign(console, orig);
  }
  assert.equal(JSON.stringify(spy).includes(secret), false);
});

test("handler: cross-origin browser posts are refused", async () => {
  const { d, calls } = deps();
  const res = await handlePost(jsonReq(TEXT, { origin: "https://evil.example", host: "x.test" }), d);
  assert.equal(res.status, 403);
  assert.equal(calls(), 0);
});

// ---------- logging audit ----------
test("privacy: server code for the extractor logs nothing but an error class name", () => {
  const root = join(import.meta.dirname, "..");
  const files = [
    ...readdirSync(join(root, "lib/labs")).map((f) => join(root, "lib/labs", f)),
    join(root, "app/api/labs/extract/route.ts"),
  ].filter((f) => f.endsWith(".ts"));
  const hits: string[] = [];
  for (const f of files) {
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line) => {
        if (/console\.(log|info|warn|error|debug)\(/.test(line)) hits.push(`${f.replace(root + "/", "")}: ${line.trim()}`);
      });
  }
  assert.deepEqual(hits, ["app/api/labs/extract/route.ts: logError: (kind) => console.warn(`[labs/extract] failed: ${kind}`),"]);
});

// ---------- helpers ----------
test("budget parsing and markdown export", () => {
  assert.deepEqual(parseBudget("EUR 120,000 to EUR 150,000"), { min: 120000, max: 150000, currency: "EUR" });
  assert.deepEqual(parseBudget("$40k - $55k"), { min: 40000, max: 55000, currency: "USD" });
  assert.equal(parseBudget("to be discussed"), null);
  const { proposal } = normalizeAnswers(RAW as never);
  const md = toMarkdown(proposal);
  for (const s of ["Northwind Outfitters", "USD 60,000 to 85,000", "Faster mobile pages", "Design sign-off: Jan 20, 2027", "Launch: Mar 14, 2027", "Next.js", "Dana Whitfield", "nightly CSV"]) {
    assert.ok(md.includes(s), s);
  }
  assert.ok(!md.includes("Open questions")); // empty fields are omitted
});

test("deadlines: labelled entries, missing year is the next occurrence, explicit year is kept, sorted chronologically", () => {
  const ref = new Date("2026-12-04T18:00:00Z");
  const out = parseDeadlines(
    ["Live by March 14", "Design sign-off January 20", "Kickoff November 1, 2026", "Retro on 2028-01-05"],
    ref,
  );
  assert.deepEqual(
    out.map(formatDeadline),
    ["Kickoff: Nov 1, 2026", "Design sign-off: Jan 20, 2027", "Launch: Mar 14, 2027", "Retro: Jan 5, 2028"],
  );
  assert.deepEqual(
    out.map((d) => d.iso),
    ["2026-11-01", "2027-01-20", "2027-03-14", "2028-01-05"],
  );
});

test("deadlines: same calendar day as the reference stays this year; a date already passed rolls forward", () => {
  const ref = new Date("2026-12-04T18:00:00Z");
  const same = parseDeadlines(["Review December 4"], ref);
  assert.deepEqual(same.map(formatDeadline), ["Review: Dec 4, 2026"]);
  const past = parseDeadlines(["Review December 3"], ref);
  assert.deepEqual(past.map(formatDeadline), ["Review: Dec 3, 2027"]);
});

test("deadlines: brief_date is the reference when the model reports one", () => {
  const { proposal } = normalizeAnswers({
    ...RAW,
    brief_date: { value: "June 1, 2026" },
    deadlines: { value: ["Launch March 14", "Workshop June 1, 2027"] },
  } as never);
  assert.deepEqual(proposal.deadlines.map(formatDeadline), ["Launch: Mar 14, 2027", "Workshop: Jun 1, 2027"]);
});

test("sentence case: title-case phrases, keep acronyms and mixed-case names", () => {
  assert.equal(toSentenceCase("Faster Mobile Pages"), "Faster mobile pages");
  assert.equal(toSentenceCase("ERP only exports nightly CSV"), "ERP only exports nightly CSV");
  assert.equal(toSentenceCase("Dana Whitfield, Head of Ecommerce"), "Dana Whitfield, Head of Ecommerce");
  assert.equal(toSentenceCase("stock levels being wrong"), "Stock levels being wrong");
  assert.equal(toSentenceCase("Next.js"), "Next.js");
  assert.equal(toSentenceCase("Shopify"), "Shopify");
});

test("cap reset copy: midnight UTC is shown in the viewer's local time", () => {
  const winter = new Date("2026-12-04T18:00:00Z");
  assert.equal(formatCapResetCopy(winter, "America/Los_Angeles"), "They reset at 4:00 PM your time");
  const summer = new Date("2026-07-04T18:00:00Z");
  assert.equal(formatCapResetCopy(summer, "America/Los_Angeles"), "They reset at 5:00 PM your time");
  assert.equal(formatCapResetCopy(winter, "UTC"), "They reset at 12:00 AM your time");
  assert.equal(formatCapResetCopy(winter, "Not/AZone"), FALLBACK_CAP_RESET_COPY);
  assert.equal(withoutResetClause("You've used today's demo runs. They reset at midnight UTC."), "You've used today's demo runs.");
  assert.equal(withoutResetClause("The demo has hit today's limit. It resets at midnight UTC."), "The demo has hit today's limit.");
});

