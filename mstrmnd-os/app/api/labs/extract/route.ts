import { briefExtractorEnabled } from "@/lib/labs/flag";
import { callGateway, extractModelId } from "@/lib/labs/extract";
import { capLimitsFromEnv, createDailyCap } from "@/lib/labs/daily-cap";
import { runtimeCacheStore } from "@/lib/labs/runtime-cache-store";
import { handleGet, handlePost, type Deps } from "@/lib/labs/handle-extract";

/**
 * Labs: Brief-to-Proposal Extractor API. Flag-gated (404 when off, always in
 * production). No database, no new secret: the AI Gateway call authenticates
 * with the project's OIDC token and the daily cap lives in memory + Runtime
 * Cache (see lib/labs/daily-cap.ts). Never logs request content.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

let deps: Deps | undefined;
function getDeps(): Deps {
  deps ??= {
    enabled: briefExtractorEnabled,
    cap: createDailyCap({ ...capLimitsFromEnv(), store: runtimeCacheStore() }),
    extractor: callGateway,
    modelId: extractModelId,
    logError: (kind) => console.warn(`[labs/extract] failed: ${kind}`),
  };
  return deps;
}

export const GET = async (req: Request) => {
  if (new URL(req.url).searchParams.get("diag") === "1" && briefExtractorEnabled()) {
    // TEMP DIAGNOSTIC (to be removed): Runtime Cache round trip.
    const out: Record<string, unknown> = {};
    const { getCache } = await import("@vercel/functions");
    for (const [label, ttl, key] of [["ttl600", 600, "k:a"], ["ttl90000", 90000, "k:b"], ["ttl40000", 40000, "k:c"]] as const) {
      try {
        const c = getCache({ namespace: "labs-brief-extractor" });
        const prev = await c.get(key);
        await c.set(key, (typeof prev === "number" ? prev : 0) + 1, { ttl, tags: ["labs-brief-extractor"], name: "daily-cap" });
        out[label] = { prev, after: await c.get(key) };
      } catch (e) {
        out[label] = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : "unknown";
      }
    }
    return Response.json(out);
  }
  return handleGet(req, getDeps());
};
export const POST = (req: Request) => handlePost(req, getDeps());
