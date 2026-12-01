/**
 * What a model can read natively. Sourced from the AI Gateway model catalog
 * tags (`vision`, `file-input`); unknown models are treated as text-only so an
 * attachment is never sent to a model that would reject the request.
 */
export interface ModelInputCaps {
  images: boolean;
  pdfs: boolean;
}

const TEXT_ONLY: ModelInputCaps = { images: false, pdfs: false };
const FULL: ModelInputCaps = { images: true, pdfs: true };

/** Catalog snapshot for the ids this app routes to (AI Gateway, 2026-11). */
const KNOWN: Record<string, ModelInputCaps> = {
  "google/gemini-4-neon": FULL,
  "google/gemini-2.5-flash": FULL,
  "google/gemini-2.5-flash-lite": FULL,
  "google/gemini-2.5-pro": FULL,
  "openai/gpt-5-mini": FULL,
  "anthropic/claude-sonnet-4.5": FULL,
  "openai/gpt-oss-120b": TEXT_ONLY,
  "openai/gpt-oss-20b": TEXT_ONLY,
};

const RULES: Array<[RegExp, ModelInputCaps]> = [
  [/gpt-oss|llama-3|deepseek|qwen(?!.*vl)|mistral-(small|large|medium)-?2?\d?$|sonar|kimi|glm/i, TEXT_ONLY],
  [/gemini|claude|gpt-4o|gpt-4\.1|gpt-5|(^|\/)o[34]/i, FULL],
  [/grok-4|grok-2-vision|pixtral|llama-4|qwen.*vl/i, { images: true, pdfs: false }],
];

/**
 * Capabilities read from the live Gateway catalog for models picked at
 * runtime. They win over the snapshot and the name rules above.
 */
const live = new Map<string, ModelInputCaps>();

export function rememberCaps(modelId: string, caps: ModelInputCaps): void {
  live.set(modelId.trim().toLowerCase(), caps);
}

export function modelCaps(modelId: string | undefined | null): ModelInputCaps {
  if (!modelId) return TEXT_ONLY;
  const id = modelId.trim().toLowerCase();
  const seen = live.get(id);
  if (seen) return seen;
  if (KNOWN[id]) return KNOWN[id];
  for (const [re, caps] of RULES) if (re.test(id)) return caps;
  return TEXT_ONLY;
}

export type InputNeed = { images: boolean; pdfs: boolean };

export function canRead(caps: ModelInputCaps, need: InputNeed): boolean {
  return (!need.images || caps.images) && (!need.pdfs || caps.pdfs);
}

export function needFor(mediaTypes: readonly string[]): InputNeed {
  return {
    images: mediaTypes.some((t) => t.startsWith("image/")),
    pdfs: mediaTypes.some((t) => t === "application/pdf"),
  };
}
