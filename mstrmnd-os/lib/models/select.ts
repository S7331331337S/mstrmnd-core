/**
 * Per-chat model selection, validated on the server.
 *
 * The browser sends the chosen model and its settings as request headers on
 * every message (`x-mstrmnd-model`, `x-mstrmnd-model-params`). The agent
 * channel sanitises them into principal attributes, and the agent's dynamic
 * `model` resolves them here against the live Gateway catalog. Anything that
 * isn't a currently listed chat model falls back to the default, then to each
 * fallback, so a stale or hand-typed slug can never produce "model not found".
 */
import { REASONING_LEVELS, type GatewayModel, type ReasoningLevel } from "./catalog";

export const MODEL_HEADER = "x-mstrmnd-model";
export const MODEL_PARAMS_HEADER = "x-mstrmnd-model-params";

/**
 * The chat default when no env override is set.
 *
 * Keep the default on a broadly available Gateway model. Experimental catalog
 * entries such as Gemini 4 Neon remain selectable, but must not make a new
 * operator's first turn depend on preview-model availability.
 */
export const DEFAULT_MODEL = "google/gemini-2.5-flash";
export const DEFAULT_FALLBACKS = ["openai/gpt-oss-120b"] as const;
export const DEFAULT_REASONING: ReasoningLevel = "medium";

export interface ModelParams {
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  reasoning?: ReasoningLevel;
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,63}\/[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/;

export function sanitizeSlug(v: unknown): string | undefined {
  return typeof v === "string" && SLUG.test(v.trim()) ? v.trim() : undefined;
}

const clampNum = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

/** Untrusted params JSON (header or attribute) → only valid, in-range fields. */
export function sanitizeParams(raw: unknown): ModelParams {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > 400) return {};
    try {
      v = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (typeof v !== "object" || v === null) return {};
  const r = v as Record<string, unknown>;
  const out: ModelParams = {};
  const t = clampNum(r.temperature, 0, 2);
  if (t !== undefined) out.temperature = Math.round(t * 100) / 100;
  const m = clampNum(r.maxOutputTokens, 256, 1_000_000);
  if (m !== undefined) out.maxOutputTokens = Math.round(m);
  const p = clampNum(r.topP, 0, 1);
  if (p !== undefined) out.topP = Math.round(p * 100) / 100;
  if (typeof r.reasoning === "string" && (REASONING_LEVELS as readonly string[]).includes(r.reasoning)) out.reasoning = r.reasoning as ReasoningLevel;
  return out;
}

export interface ModelRequest {
  model?: string;
  params: ModelParams;
}

export function parseModelHeaders(headers: { get(name: string): string | null }): ModelRequest {
  return { model: sanitizeSlug(headers.get(MODEL_HEADER)), params: sanitizeParams(headers.get(MODEL_PARAMS_HEADER)) };
}

export interface ModelDecision {
  /** The model the agent will call. */
  id: string;
  /** What the person asked for, when it differs from `id`. */
  requested?: string;
  /** Why we didn't use the request, when we didn't. */
  reason?: "unknown-model" | "not-chat-capable";
  reasoning: ReasoningLevel | "provider-default";
  contextWindow: number;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  /** What the model can read natively. */
  caps: { images: boolean; pdfs: boolean };
}

/**
 * Pick the model for a turn. `chain` is the default followed by its
 * fallbacks; the first entry the live catalog lists is used when the request
 * is missing or invalid. Settings the model doesn't support are dropped.
 */
export function decideModel(input: {
  request: ModelRequest;
  catalog: readonly GatewayModel[];
  chain: readonly string[];
}): ModelDecision {
  const { request, catalog, chain } = input;
  const find = (id: string) => catalog.find((m) => m.id === id);
  let reason: ModelDecision["reason"];
  let picked = request.model ? find(request.model) : undefined;
  if (request.model && !picked) reason = "unknown-model";
  picked ??= chain.map(find).find((m): m is GatewayModel => Boolean(m));
  const requestedDiffers = request.model !== undefined && picked?.id !== request.model;

  if (!picked) {
    // Nothing from the chain is listed (catalog outage, renamed models): trust the default slug.
    const id = chain[0];
    return {
      id,
      ...(requestedDiffers ? { requested: request.model, reason: reason ?? "unknown-model" } : {}),
      reasoning: "provider-default",
      contextWindow: 128_000,
      caps: { images: false, pdfs: false },
    };
  }

  const p = request.params;
  let reasoning: ModelDecision["reasoning"] = "provider-default";
  if (picked.reasoning) {
    const levels = picked.reasoningLevels;
    if (p.reasoning && (levels.length === 0 || levels.includes(p.reasoning))) reasoning = p.reasoning;
    else if (levels.length === 0 || levels.includes(DEFAULT_REASONING)) reasoning = DEFAULT_REASONING;
    else reasoning = levels[Math.floor(levels.length / 2)];
  }
  const maxCap = picked.maxOutput > 0 ? picked.maxOutput : undefined;
  return {
    id: picked.id,
    ...(requestedDiffers ? { requested: request.model, reason: reason ?? "unknown-model" } : {}),
    reasoning,
    contextWindow: picked.contextWindow > 0 ? picked.contextWindow : 128_000,
    ...(picked.temperature && p.temperature !== undefined ? { temperature: p.temperature } : {}),
    ...(p.maxOutputTokens !== undefined ? { maxOutputTokens: maxCap ? Math.min(p.maxOutputTokens, maxCap) : p.maxOutputTokens } : {}),
    ...(picked.topP && p.topP !== undefined ? { topP: p.topP } : {}),
    caps: { images: picked.vision, pdfs: picked.files },
  };
}

export function modelChain(env: Record<string, string | undefined> = process.env): string[] {
  const primary = sanitizeSlug(env.MSTRMND_MODEL) ?? DEFAULT_MODEL;
  const raw = env.MSTRMND_MODEL_FALLBACKS;
  const fallbacks = (raw === undefined ? [...DEFAULT_FALLBACKS] : raw.split(",").map((s) => s.trim()))
    .map(sanitizeSlug)
    .filter((s): s is string => Boolean(s));
  return [primary, ...fallbacks.filter((f) => f !== primary)];
}

/** Settings the switcher should offer for a model, from the catalog entry. */
export function supportedParams(m: GatewayModel): { temperature: boolean; topP: boolean; maxOutputTokens: number; reasoning: ReasoningLevel[] } {
  return {
    temperature: m.temperature,
    topP: m.topP,
    maxOutputTokens: m.maxOutput,
    reasoning: m.reasoning ? (m.reasoningLevels.length ? m.reasoningLevels : []) : [],
  };
}
