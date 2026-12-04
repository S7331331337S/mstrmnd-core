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

/**
 * openai/gpt-4.1 is the dotted slug from GET https://ai-gateway.vercel.sh/v1/models.
 * It is a non-reasoning OpenAI model with tool-use. anthropic/claude-sonnet-4.5
 * (also dotted, also on that list) reached the gateway when requested with no
 * fallback, but completed 0 tokens on this project, so it is not used here.
 * No fallback list: a bad slug fails loudly. OIDC only, no API key. Gemini stays out.
 */
const MODEL_ID = "openai/gpt-4.1";

let deps: Deps | undefined;
function getDeps(): Deps {
  deps ??= {
    enabled: steerEnabled,
    cap: createDailyCap(DEFAULT_CAP),
    model: () => gateway(MODEL_ID),
    modelId: () => MODEL_ID,
    // A handle per call: one built at module scope may not see other instances' writes.
    relay: keyValueRelay(() => getCache({ namespace: "labs-steer" })),
    allowTestHooks: () => process.env.VERCEL_ENV !== "production",
    logError: (kind) => console.warn(`[labs/steer] failed: ${kind}`),
    logServed: (model) => console.warn(`[labs/steer] served: ${model}`),
    logProvider: (detail) => console.warn(`[labs/steer] provider: ${detail}`),
  };
  return deps;
}

export const GET = (req: Request) => handleGet(req, getDeps());
export const POST = (req: Request) => handlePost(req, getDeps());
