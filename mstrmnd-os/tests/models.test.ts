import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FEATURED_MODELS,
  SNAPSHOT,
  clearCatalogCache,
  getCatalog,
  groupByProvider,
  normalizeCatalog,
  reasoningLevelsOf,
} from "../lib/models/catalog";
import { capabilityChips, formatContext, formatPrice, matchesQuery } from "../lib/models/format";
import {
  DEFAULT_MODEL,
  MODEL_HEADER,
  MODEL_PARAMS_HEADER,
  decideModel,
  modelChain,
  parseModelHeaders,
  sanitizeParams,
  sanitizeSlug,
} from "../lib/models/select";
import { EMPTY_PREF, adoptDraft, loadModelPref, modelHeaders, modelPrefKey, saveModelPref } from "../lib/chat-model-prefs";
import { modelCaps, rememberCaps } from "../lib/model-capabilities";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/gateway-models.json", import.meta.url), "utf8"));
const catalog = normalizeCatalog(fixture);
const byId = (id: string) => catalog.find((m) => m.id === id)!;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

test("the catalog keeps only chat-capable models (language + tool use) and reads the Gateway fields", () => {
  const ids = catalog.map((m) => m.id);
  assert.ok(ids.includes("google/gemini-4-neon"));
  assert.ok(!ids.includes("bfl/flux-2-flex"), "image models are dropped");
  assert.ok(!ids.includes("alibaba/qwen3-embedding-0.6b"), "embedding models are dropped");
  assert.ok(!ids.includes("elorian/glimpse"), "language models without tool use are dropped");

  const neon = byId("google/gemini-4-neon");
  assert.equal(neon.provider, "google");
  assert.equal(neon.contextWindow, 1_000_000);
  assert.equal(neon.inputPerM, 3);
  assert.equal(neon.outputPerM, 15);
  assert.deepEqual(neon.reasoningLevels, ["low", "medium", "high", "xhigh"]);
  assert.ok(neon.vision && neon.files && neon.video && neon.tools && neon.reasoning && neon.temperature);

  const oss = byId("openai/gpt-oss-120b");
  assert.equal(oss.vision, false);
  assert.equal(oss.files, false);
});

test("reasoning levels come only from effort options, ascending, ignoring unknown values", () => {
  assert.deepEqual(reasoningLevelsOf({ reasoning_options: [{ type: "toggle" }, { type: "effort", values: ["high", "low", "weird", "medium"] }] }), ["low", "medium", "high"]);
  assert.deepEqual(reasoningLevelsOf({}), []);
});

test("grouping: featured first (Gemini 4 Neon on top), then providers A to Z, newest first", () => {
  const { featured, groups } = groupByProvider(catalog);
  assert.equal(featured[0].id, "google/gemini-4-neon");
  assert.deepEqual(featured.map((m) => m.id), FEATURED_MODELS.filter((id) => catalog.some((m) => m.id === id)));
  assert.deepEqual(groups.map((g) => g.provider), [...groups.map((g) => g.provider)].sort());
  const google = groups.find((g) => g.provider === "google")!;
  const released = google.models.map((m) => m.released ?? 0);
  assert.deepEqual(released, [...released].sort((a, b) => b - a));
});

test("formatting: context, price and capability chips", () => {
  assert.equal(formatContext(1_000_000), "1M");
  assert.equal(formatContext(131_072), "131k");
  assert.equal(formatContext(0), "n/a");
  assert.equal(formatPrice(byId("google/gemini-4-neon")), "$3 / $15");
  assert.equal(formatPrice(byId("google/gemini-2.5-flash")), "$0.3 / $2.5");
  assert.equal(formatPrice({ inputPerM: null, outputPerM: 1 }), "n/a");
  assert.deepEqual(capabilityChips(byId("openai/gpt-oss-120b")), ["tools", "reasoning"]);
  assert.ok(capabilityChips(byId("google/gemini-4-neon")).includes("vision"));
  assert.equal(matchesQuery(byId("google/gemini-4-neon"), "neon"), true);
  assert.equal(matchesQuery(byId("google/gemini-4-neon"), "claude"), false);
});

test("getCatalog: cached, deduped, stale on failure, snapshot when nothing was ever fetched", async () => {
  clearCatalogCache();
  let calls = 0;
  let clock = 1_000_000;
  const ok = (async () => (calls++, new Response(JSON.stringify(fixture)))) as unknown as typeof fetch;
  const bad = (async () => (calls++, new Response("nope", { status: 503 }))) as unknown as typeof fetch;
  const now = () => clock;

  const cold = await getCatalog(bad, now);
  assert.equal(cold.source, "snapshot");
  assert.deepEqual(cold.models, SNAPSHOT);
  assert.ok(cold.models.some((m) => m.id === DEFAULT_MODEL), "the default is always valid offline");
  clock += 31_000; // past the failure back-off

  const [a, b] = await Promise.all([getCatalog(ok, now), getCatalog(ok, now)]);
  assert.equal(a.source, "live");
  assert.equal(b.models.length, a.models.length);
  assert.equal(calls, 2, "one failed + one live request, not two live ones");

  await getCatalog(ok, now);
  assert.equal(calls, 2, "served from cache inside the TTL");

  clock += 11 * 60 * 1000;
  const stale = await getCatalog(bad, now);
  assert.equal(stale.source, "stale");
  assert.equal(stale.models.length, a.models.length);
  clearCatalogCache();
});

test("sanitizers: slugs and params from untrusted input", () => {
  assert.equal(sanitizeSlug("google/gemini-4-neon"), "google/gemini-4-neon");
  assert.equal(sanitizeSlug("anthropic/claude-sonnet-4.5"), "anthropic/claude-sonnet-4.5");
  assert.equal(sanitizeSlug("../../etc/passwd"), undefined);
  assert.equal(sanitizeSlug("no-slash"), undefined);
  assert.equal(sanitizeSlug("a/b c"), undefined);
  assert.equal(sanitizeSlug(42), undefined);
  assert.deepEqual(sanitizeParams('{"temperature":9,"maxOutputTokens":10,"topP":-1,"reasoning":"xhigh","x":1}'), { temperature: 2, maxOutputTokens: 256, topP: 0, reasoning: "xhigh" });
  assert.deepEqual(sanitizeParams('{"reasoning":"turbo"}'), {});
  assert.deepEqual(sanitizeParams("not json"), {});
  assert.deepEqual(sanitizeParams("x".repeat(500)), {});
  const h = new Headers({ [MODEL_HEADER]: "openai/gpt-oss-120b", [MODEL_PARAMS_HEADER]: '{"temperature":0.2}' });
  assert.deepEqual(parseModelHeaders(h), { model: "openai/gpt-oss-120b", params: { temperature: 0.2 } });
  assert.deepEqual(parseModelHeaders(new Headers()), { model: undefined, params: {} });
});

test("modelChain: Gemini 4 Neon first, then 2.5 Flash, then gpt-oss, honoring env", () => {
  assert.deepEqual(modelChain({}), ["google/gemini-4-neon", "google/gemini-2.5-flash", "openai/gpt-oss-120b"]);
  assert.deepEqual(modelChain({ MSTRMND_MODEL: "openai/gpt-5-mini", MSTRMND_MODEL_FALLBACKS: "" }), ["openai/gpt-5-mini"]);
  assert.deepEqual(modelChain({ MSTRMND_MODEL: "google/gemini-2.5-flash" }), ["google/gemini-2.5-flash", "openai/gpt-oss-120b"], "primary is not repeated as a fallback");
  assert.deepEqual(modelChain({ MSTRMND_MODEL: "bad slug" }).slice(0, 1), [DEFAULT_MODEL]);
});

const chain = ["google/gemini-4-neon", "google/gemini-2.5-flash", "openai/gpt-oss-120b"];

test("decideModel: a listed pick wins; reasoning defaults to medium and keeps only supported settings", () => {
  const d = decideModel({ request: { model: "google/gemini-2.5-flash", params: { reasoning: "high", temperature: 0.4, topP: 0.5 } }, catalog, chain });
  assert.equal(d.id, "google/gemini-2.5-flash");
  assert.equal(d.requested, undefined);
  assert.equal(d.reasoning, "high");
  assert.equal(d.temperature, 0.4);
  assert.equal(d.topP, undefined, "top-p isn't offered by this model, so it is dropped");
  assert.equal(d.contextWindow, 1_000_000);
  assert.deepEqual(d.caps, { images: true, pdfs: true });

  const none = decideModel({ request: { params: {} }, catalog, chain });
  assert.equal(none.id, "google/gemini-4-neon", "no pick = the default");
  assert.equal(none.reasoning, "medium");
});

test("decideModel: xhigh is allowed on Gemini 4 Neon but not where the model doesn't list it", () => {
  assert.equal(decideModel({ request: { model: "google/gemini-4-neon", params: { reasoning: "xhigh" } }, catalog, chain }).reasoning, "xhigh");
  const other = decideModel({ request: { model: "google/gemini-2.5-flash", params: { reasoning: "xhigh" } }, catalog, chain });
  assert.equal(other.reasoning, "medium", "falls back to the default level");
});

test("decideModel: unknown, retired or hand-typed slugs fall back instead of producing 'model not found'", () => {
  const d = decideModel({ request: { model: "xai/grok-4", params: {} }, catalog, chain });
  assert.equal(d.id, "google/gemini-4-neon");
  assert.equal(d.requested, "xai/grok-4");
  assert.equal(d.reason, "unknown-model");

  // Default itself missing from the catalog: the next one in the chain is used.
  const noNeon = catalog.filter((m) => m.id !== "google/gemini-4-neon");
  assert.equal(decideModel({ request: { model: "x/y", params: {} }, catalog: noNeon, chain }).id, "google/gemini-2.5-flash");

  // Catalog unavailable altogether: trust the head of the chain.
  const empty = decideModel({ request: { model: "x/y", params: {} }, catalog: [], chain });
  assert.equal(empty.id, "google/gemini-4-neon");
  assert.equal(empty.reasoning, "provider-default");
});

test("decideModel: max output is capped by the model's limit; live capabilities feed the attachment guard", () => {
  const d = decideModel({ request: { model: "openai/gpt-oss-120b", params: { maxOutputTokens: 900_000 } }, catalog, chain });
  assert.equal(d.maxOutputTokens, byId("openai/gpt-oss-120b").maxOutput);
  assert.deepEqual(d.caps, { images: false, pdfs: false });
  rememberCaps("vendor/brand-new-vision", { images: true, pdfs: false });
  assert.deepEqual(modelCaps("vendor/brand-new-vision"), { images: true, pdfs: false });
  assert.deepEqual(modelCaps("google/gemini-4-neon"), { images: true, pdfs: true });
});

test("per-chat prefs: saved per session, draft adopted by the new chat, sign-out prefix, headers", () => {
  const s = memoryStorage();
  assert.deepEqual(loadModelPref(s, "u1", undefined), EMPTY_PREF);
  saveModelPref(s, "u1", undefined, { model: "openai/gpt-oss-120b", params: { temperature: 0.3 } });
  assert.deepEqual(loadModelPref(s, "u1", undefined), { model: "openai/gpt-oss-120b", params: { temperature: 0.3 } });
  assert.deepEqual(adoptDraft(s, "u1", "sess-1"), { model: "openai/gpt-oss-120b", params: { temperature: 0.3 } });
  assert.deepEqual(loadModelPref(s, "u1", "sess-1").model, "openai/gpt-oss-120b");
  assert.deepEqual(loadModelPref(s, "u1", undefined), EMPTY_PREF, "draft cleared");
  assert.deepEqual(loadModelPref(s, "u1", "sess-2"), EMPTY_PREF, "other chats are independent");
  assert.ok(modelPrefKey("u1", "sess-1").startsWith("mstrmnd:maestro-session:"), "wiped on sign-out with the cursor");
  saveModelPref(s, "u1", "sess-1", EMPTY_PREF);
  assert.equal(s.getItem(modelPrefKey("u1", "sess-1")), null, "an empty pick removes the record");
  s.setItem(modelPrefKey("u1", "bad"), "{not json");
  assert.deepEqual(loadModelPref(s, "u1", "bad"), EMPTY_PREF);
  assert.deepEqual(modelHeaders({ model: "a/b", params: { topP: 0.5 } }), { [MODEL_HEADER]: "a/b", [MODEL_PARAMS_HEADER]: '{"topP":0.5}' });
  assert.deepEqual(modelHeaders(EMPTY_PREF), {});
});
