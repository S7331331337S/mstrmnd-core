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
    try {
      const { getCache } = await import("@vercel/functions");
      const c = getCache({ namespace: "labs-diag" });
      const k = "fixedkey";
      const t0 = Date.now();
      out.before = await c.get(k);
      out.getMs = Date.now() - t0;
      await c.set(k, ((typeof out.before === "number" ? out.before : 0) as number) + 1, { ttl: 600, tags: ["labs-brief-extractor"], name: "daily-cap" });
      out.after = await c.get(k);
      out.total = Date.now() - t0;
    } catch (e) {
      out.err = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : "unknown";
    }
    return Response.json(out);
  }
  return handleGet(req, getDeps());
};
export const POST = (req: Request) => handlePost(req, getDeps());
