import { experimental_extract as extract, gateway } from "ai";
import {
  ProposalSchema,
  parseBudget,
  parseBriefDate,
  parseDeadlines,
  toSentenceCase,
  type ExtractResponse,
  type FieldKey,
  type Proposal,
} from "./brief-schema";

/**
 * AI Gateway extraction model. `scaledown/extract-1` is an *extraction* model:
 * it is called with `experimental_extract` (AI SDK 7.0.176+), not
 * `generateObject`, and supports `text` fields and `list` of `text` only. It
 * takes text, images and PDFs as the `state`. Auth is the project's Vercel OIDC
 * token via the AI Gateway provider; this module never reads or sets a key.
 * https://vercel.com/docs/ai-gateway/modalities/extraction
 */
export const DEFAULT_EXTRACT_MODEL = "scaledown/extract-1";

export function extractModelId(): string {
  return process.env.LABS_EXTRACT_MODEL?.trim() || DEFAULT_EXTRACT_MODEL;
}

const FIELDS = {
  client: { type: "text", instructions: "The name of the client company or organisation the brief is from" },
  goals: { type: "list", items: "text", instructions: "What the client wants to achieve: goals, outcomes and requested features, one short item each" },
  budget: { type: "text", instructions: "The budget or budget range exactly as stated, including currency" },
  deadlines: { type: "list", items: "text", instructions: "Deadlines, launch dates and milestones, each as a short label plus the date, for example 'Launch: March 14' or 'Design sign-off: January 20'" },
  brief_date: { type: "text", instructions: "The date of the brief itself if stated (email date, as-of date or document date)" },
  stack_hints: { type: "list", items: "text", instructions: "Technologies, platforms, systems or tools mentioned or preferred" },
  stakeholders: { type: "list", items: "text", instructions: "People involved, each with their name and role" },
  risks: { type: "list", items: "text", instructions: "Risks, constraints, concerns and unknowns the brief raises" },
  open_questions: { type: "list", items: "text", instructions: "Decisions not yet made or questions the brief leaves open" },
} as const;

export type ExtractState = string | Array<{ type: "file"; data: Uint8Array; mediaType: string }>;

export type Extractor = (state: ExtractState) => Promise<ExtractResponse["usage"] & { raw: RawAnswers }>;
type RawAnswers = Record<keyof typeof FIELDS, { value: string | string[] | null; confidence?: number }>;

/** The real call. Never logs the state. */
export const callGateway: Extractor = async (state) => {
  const result = await extract({
    model: gateway.extractionModel(extractModelId()),
    state,
    fields: FIELDS,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(45_000),
  });
  return { ...result.usage, raw: result.answers as unknown as RawAnswers };
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 280);

function cleanList(v: string | string[] | null | undefined): string[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const s = clean(String(raw));
    const k = s.toLowerCase();
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
    if (out.length >= 12) break;
  }
  return out;
}

/** Model answers -> schema-valid proposal (Zod parse) plus per-field confidence. */
export function normalizeAnswers(raw: RawAnswers): { proposal: Proposal; confidence: ExtractResponse["confidence"] } {
  const text = (v: string | string[] | null | undefined) => {
    const s = typeof v === "string" ? clean(v) : Array.isArray(v) ? clean(v.join(", ")) : "";
    return s || null;
  };
  const budgetRaw = text(raw.budget?.value);
  const reference = parseBriefDate(text(raw.brief_date?.value)) ?? new Date();
  const proposal = ProposalSchema.parse({
    client: text(raw.client?.value),
    goals: cleanList(raw.goals?.value).map(toSentenceCase),
    budget: parseBudget(budgetRaw),
    budget_raw: budgetRaw,
    deadlines: parseDeadlines(cleanList(raw.deadlines?.value), reference),
    stack_hints: cleanList(raw.stack_hints?.value).map(toSentenceCase),
    stakeholders: cleanList(raw.stakeholders?.value).map(toSentenceCase),
    risks: cleanList(raw.risks?.value).map(toSentenceCase),
    open_questions: cleanList(raw.open_questions?.value).map(toSentenceCase),
  });
  const confidence: ExtractResponse["confidence"] = {};
  for (const k of Object.keys(FIELDS) as Array<keyof typeof FIELDS>) {
    if (k === "brief_date") continue;
    const c = raw[k]?.confidence;
    if (typeof c === "number" && Number.isFinite(c)) confidence[k as FieldKey] = Math.max(0, Math.min(1, c));
  }
  return { proposal, confidence };
}
