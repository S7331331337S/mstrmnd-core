import { gateway } from "ai";
import { getCache } from "@vercel/functions";
import { steerEnabled } from "@/lib/labs/steer/flag";
import { DEFAULT_CAP, createDailyCap } from "@/lib/labs/steer/daily-cap";
import { keyValueRelay } from "@/lib/labs/steer/relay";
import { handleGet, handlePost, type Deps } from "@/lib/labs/steer/handle";

/**
 * Labs: Steerable Agent Run API. Flag-gated (404 when off, always in
 * production). No database and no new secret: the AI Gateway call
 * authenticates with the project's OIDC token, the daily cap is in memory,
 * and cross-instance steers relay through the Runtime Cache (see
 * lib/labs/steer/relay.ts). Never logs request content.
 */
export const runtime = "nodejs";
export const maxDuration = 180;
export const dynamic = "force-dynamic";

/** Claude honors forced tool choice reliably on this demo; GPT-5 mini is the Gateway fallback. Gemini is not used — it missed the required tool too often. OIDC only, no API key. */
const MODEL_ID = "anthropic/claude-sonnet-4.5";
const FALLBACKS = ["openai/gpt-5-mini"];

let deps: Deps | undefined;
function getDeps(): Deps {
  deps ??= {
    enabled: steerEnabled,
    cap: createDailyCap(DEFAULT_CAP),
    model: () => gateway(MODEL_ID),
    modelId: () => MODEL_ID,
    providerOptions: { gateway: { models: FALLBACKS } },
    // A handle per call: one built at module scope may not see other instances' writes.
    relay: keyValueRelay(() => getCache({ namespace: "labs-steer" })),
    allowTestHooks: () => process.env.VERCEL_ENV !== "production",
    logError: (kind) => console.warn(`[labs/steer] failed: ${kind}`),
  };
  return deps;
}

export const GET = (req: Request) => handleGet(req, getDeps());
export const POST = (req: Request) => handlePost(req, getDeps());
