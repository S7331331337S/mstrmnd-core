/**
 * Plugins feature flag. Off unless `MSTRMND_PLUGINS=1` (server) or
 * `NEXT_PUBLIC_MSTRMND_PLUGINS=1` (also shows the nav entry). Connections that
 * hold a credential additionally need `MSTRMND_PLUGINS_KEY` (see crypto.ts);
 * without it only no-auth servers and Vercel Connect entries can be added.
 */
type Env = Record<string, string | undefined>;

export function pluginsEnabled(env: Env = process.env): boolean {
  return env.MSTRMND_PLUGINS === "1" || env.NEXT_PUBLIC_MSTRMND_PLUGINS === "1";
}

/** "MSTRMND bots" design stub (no runtime yet). */
export function botsPreviewEnabled(env: Env = process.env): boolean {
  return pluginsEnabled(env) && (env.MSTRMND_BOTS_PREVIEW === "1" || env.NEXT_PUBLIC_MSTRMND_BOTS_PREVIEW === "1");
}

/** Vercel Connect connector UIDs attached to this project (comma separated). */
export function attachedConnectors(env: Env = process.env): Set<string> {
  return new Set(
    (env.MSTRMND_CONNECT_CONNECTORS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}
