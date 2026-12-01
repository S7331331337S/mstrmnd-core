/**
 * The AI Gateway model catalog, as the chat model switcher and the agent see it.
 *
 * Source of truth is the Gateway's own listing (`/v1/models`, the endpoint the
 * AI SDK's `getAvailableModels()` wraps), fetched server-side and cached. It
 * carries context windows, per-token pricing, capability tags and the reasoning
 * levels each model accepts. We keep only chat-capable models (language models
 * that can call tools, which the agent loop needs), normalise them, and group
 * by provider. If the listing can't be reached we fall back to the last good
 * copy, then to a tiny built-in snapshot, so selection never depends on the
 * network being up and a stale pick can still be validated.
 */

export const GATEWAY_MODELS_URL = "https://ai-gateway.vercel.sh/v1/models";

/** Reasoning levels eve understands, in ascending order. */
export const REASONING_LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

export interface GatewayModel {
  id: string;
  name: string;
  provider: string;
  description: string;
  contextWindow: number;
  maxOutput: number;
  /** USD per 1M tokens. */
  inputPerM: number | null;
  outputPerM: number | null;
  tags: string[];
  vision: boolean;
  files: boolean;
  video: boolean;
  tools: boolean;
  reasoning: boolean;
  /** Effort levels the model accepts, ascending; empty when it has no effort control. */
  reasoningLevels: ReasoningLevel[];
  temperature: boolean;
  topP: boolean;
  fast: boolean;
  released: number | null;
}

type Raw = Record<string, unknown>;
const isRec = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const perM = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.round(n * 1_000_000 * 1000) / 1000;
};

export function reasoningLevelsOf(raw: Raw): ReasoningLevel[] {
  const opts = Array.isArray(raw.reasoning_options) ? raw.reasoning_options : [];
  const levels = new Set<ReasoningLevel>();
  for (const o of opts) {
    if (!isRec(o) || o.type !== "effort" || !Array.isArray(o.values)) continue;
    for (const v of o.values) if ((REASONING_LEVELS as readonly unknown[]).includes(v)) levels.add(v as ReasoningLevel);
  }
  return REASONING_LEVELS.filter((l) => levels.has(l));
}

/** Normalise one raw catalog entry; null for anything that isn't a usable chat model. */
export function normalizeModel(raw: unknown): GatewayModel | null {
  if (!isRec(raw) || typeof raw.id !== "string" || !raw.id.includes("/")) return null;
  if (raw.type !== "language") return null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === "string") : [];
  if (!tags.includes("tool-use")) return null; // the agent loop needs tool calling
  const params = Array.isArray(raw.supported_parameters) ? raw.supported_parameters : [];
  const modalities = isRec(raw.modalities) && Array.isArray(raw.modalities.input) ? raw.modalities.input : [];
  const pricing = isRec(raw.pricing) ? raw.pricing : {};
  const id = raw.id;
  const levels = reasoningLevelsOf(raw);
  return {
    id,
    name: typeof raw.name === "string" && raw.name ? raw.name : id.split("/").pop() ?? id,
    provider: id.split("/")[0],
    description: typeof raw.description === "string" ? raw.description : "",
    contextWindow: num(raw.context_window) ?? 0,
    maxOutput: num(raw.max_tokens) ?? 0,
    inputPerM: perM(pricing.input),
    outputPerM: perM(pricing.output),
    tags,
    vision: tags.includes("vision") || modalities.includes("image"),
    files: tags.includes("file-input") || modalities.includes("pdf"),
    video: tags.includes("video-input") || modalities.includes("video"),
    tools: true,
    reasoning: tags.includes("reasoning") || levels.length > 0,
    reasoningLevels: levels,
    temperature: raw.temperature === false ? false : params.includes("temperature") || raw.temperature === true,
    topP: params.includes("top_p"),
    fast: tags.includes("fast"),
    released: num(raw.released),
  };
}

export function normalizeCatalog(payload: unknown): GatewayModel[] {
  const list = isRec(payload) && Array.isArray(payload.data) ? payload.data : Array.isArray(payload) ? payload : [];
  const seen = new Set<string>();
  const out: GatewayModel[] = [];
  for (const raw of list) {
    const m = normalizeModel(raw);
    if (m && !seen.has(m.id)) {
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

/** Models shown first, in this order, when the live catalog lists them. */
export const FEATURED_MODELS = ["google/gemini-4-neon", "google/gemini-2.5-flash", "openai/gpt-oss-120b"] as const;

export interface ProviderGroup {
  provider: string;
  models: GatewayModel[];
}

/** Featured models first, then providers A→Z with newest models first inside each. */
export function groupByProvider(models: readonly GatewayModel[]): { featured: GatewayModel[]; groups: ProviderGroup[] } {
  const featured = FEATURED_MODELS.map((id) => models.find((m) => m.id === id)).filter((m): m is GatewayModel => Boolean(m));
  const byProvider = new Map<string, GatewayModel[]>();
  for (const m of models) {
    const list = byProvider.get(m.provider) ?? [];
    list.push(m);
    byProvider.set(m.provider, list);
  }
  const groups = [...byProvider.entries()]
    .map(([provider, list]) => ({
      provider,
      models: list.sort((a, b) => (b.released ?? 0) - (a.released ?? 0) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.provider.localeCompare(b.provider));
  return { featured, groups };
}

/** Built-in last resort (2026-12): enough to validate the default chain offline. */
export const SNAPSHOT: GatewayModel[] = [
  snap("google/gemini-4-neon", "Gemini 4 Neon", 1_000_000, 3, 15, ["low", "medium", "high", "xhigh"], true),
  snap("google/gemini-2.5-flash", "Gemini 2.5 Flash", 1_000_000, 0.3, 2.5, ["none", "low", "medium", "high"], true),
  snap("openai/gpt-oss-120b", "GPT OSS 120B", 131_072, 0.1, 0.5, ["low", "medium", "high"], false),
];

function snap(
  id: string,
  name: string,
  contextWindow: number,
  inputPerM: number,
  outputPerM: number,
  reasoningLevels: ReasoningLevel[],
  vision: boolean,
): GatewayModel {
  return {
    id,
    name,
    provider: id.split("/")[0],
    description: "",
    contextWindow,
    maxOutput: 65_535,
    inputPerM,
    outputPerM,
    tags: ["tool-use", "reasoning", ...(vision ? ["vision", "file-input"] : [])],
    vision,
    files: vision,
    video: false,
    tools: true,
    reasoning: true,
    reasoningLevels,
    temperature: true,
    topP: false,
    fast: false,
    released: null,
  };
}

/* ------------------------------------------------------------------ cache */

const TTL_MS = 10 * 60 * 1000;
let cache: { at: number; models: GatewayModel[] } | null = null;
let inflight: Promise<GatewayModel[]> | null = null;
let failedAt = 0;
const RETRY_MS = 30_000;

export interface CatalogResult {
  models: GatewayModel[];
  /** "live" fresh from the Gateway, "stale" a previous fetch after a failure, "snapshot" built-in. */
  source: "live" | "stale" | "snapshot";
}

export function clearCatalogCache(): void {
  cache = null;
  inflight = null;
  failedAt = 0;
}

async function fetchCatalog(fetchImpl: typeof fetch): Promise<GatewayModel[]> {
  const res = await fetchImpl(GATEWAY_MODELS_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`AI Gateway model list returned ${res.status}`);
  const models = normalizeCatalog(await res.json());
  if (models.length === 0) throw new Error("AI Gateway model list was empty");
  return models;
}

/** Cached for 10 minutes; one request in flight at a time; never throws. */
export async function getCatalog(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<CatalogResult> {
  if (cache && now() - cache.at < TTL_MS) return { models: cache.models, source: "live" };
  const fallback = (): CatalogResult => (cache ? { models: cache.models, source: "stale" } : { models: SNAPSHOT, source: "snapshot" });
  if (failedAt && now() - failedAt < RETRY_MS) return fallback();
  try {
    inflight ??= fetchCatalog(fetchImpl).finally(() => {
      inflight = null;
    });
    const models = await inflight;
    cache = { at: now(), models };
    failedAt = 0;
    return { models, source: "live" };
  } catch {
    failedAt = now();
    return fallback();
  }
}
