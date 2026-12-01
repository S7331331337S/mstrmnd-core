import { getCache } from "@vercel/functions";
import type { CountStore } from "./daily-cap";

/**
 * Vercel Runtime Cache as a shared counter store. Needs no secret or env var;
 * scoped per environment (preview and production never share entries). Calls
 * are bounded to 800ms so a slow cache can never hold up a request.
 */
const withTimeout = <T>(p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 800))]);

export function runtimeCacheStore(): CountStore {
  // Created per call, inside the request: a handle built once at module scope
  // and reused across requests did not see other instances' writes on preview.
  const cache = () => getCache({ namespace: "labs-brief-extractor" });
  return {
    async get(key) {
      const v = await withTimeout(cache().get(key));
      return typeof v === "number" ? v : undefined;
    },
    async set(key, value, ttlSeconds) {
      await withTimeout(cache().set(key, value, { ttl: ttlSeconds, tags: ["labs-brief-extractor"], name: "daily-cap" }));
    },
  };
}
