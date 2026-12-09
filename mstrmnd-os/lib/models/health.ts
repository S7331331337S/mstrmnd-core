import { getCatalog } from "./catalog";
import { modelChain } from "./select";

/**
 * Model health from the live gateway catalog — the dashboard's live
 * "model health" signal (chatbot salvage priority #2: keep the
 * health-check pattern, replace the list).
 *
 * Mstrmnd's curated list is the chain (gemini-2.5-flash free tier,
 * gemini-4-neon, plus fallbacks from MSTRMND_MODEL / MSTRMND_MODEL_FALLBACKS)
 * — NOT the template's list. No extra network calls beyond getCatalog
 * (already cached, 10 min); nothing here pings the gateway per model.
 * A model the catalog doesn't list is reported as unlisted, not as an
 * error — the chain falls back to the next listed model at runtime.
 */

export interface ModelHealthEntry {
  id: string;
  /** Listed in the live gateway catalog (or its stale/snapshot copy). */
  inCatalog: boolean;
  /** First in the chain — the configured primary. */
  primary: boolean;
}

export interface ModelHealth {
  catalogSource: "live" | "stale" | "snapshot";
  catalogCount: number;
  models: ModelHealthEntry[];
}

export async function getModelHealth(): Promise<ModelHealth> {
  const chain = modelChain();
  const { models, source } = await getCatalog();
  const listed = new Set(models.map((m) => m.id));
  return {
    catalogSource: source,
    catalogCount: models.length,
    models: chain.map((id, i) => ({
      id,
      inCatalog: listed.has(id),
      primary: i === 0,
    })),
  };
}
