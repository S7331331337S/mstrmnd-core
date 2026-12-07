import { PluginDefinitionError, isMstrmndPlugin, type MstrmndPlugin } from "./define";
import type { PluginGrants } from "./host";

/** Comma-separated npm package names; each must be in TRUSTED_PLUGIN_PACKAGES. */
export const PLUGINS_ENV = "MSTRMND_CORE_PLUGINS";
export const PLUGIN_NETWORK_ENV = "MSTRMND_CORE_PLUGIN_NETWORK";
export const PLUGIN_CREDENTIALS_ENV = "MSTRMND_CORE_PLUGIN_CREDENTIALS";

/**
 * Explicit allowlist of trusted plugin package names. MSTRMND_CORE_PLUGINS can
 * only *select* from this list; it can never introduce new code. Adding a
 * plugin is therefore a reviewed code change, not an env-var edit. Paths and
 * URL-style specifiers (file:, data:, http:, node:) are always refused.
 * Even allowlisted third-party plugins stay limited to `read` / `stage`.
 */
export const TRUSTED_PLUGIN_PACKAGES: readonly string[] = Object.freeze([]);

const PACKAGE_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function assertTrusted(spec: string, allow: readonly string[]): void {
  if (!PACKAGE_NAME.test(spec)) {
    throw new PluginDefinitionError(
      `plugin ${spec} refused: only bare package names are allowed (no paths or URL specifiers)`
    );
  }
  if (!allow.includes(spec)) {
    throw new PluginDefinitionError(
      `plugin ${spec} refused: not in TRUSTED_PLUGIN_PACKAGES allowlist`
    );
  }
}

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Import plugin modules. Each must default-export (or export `plugin`) a
 * value from definePlugin(). Any failure throws so a host never starts with a
 * partially loaded, silently degraded plugin set.
 */
export async function loadPlugins(
  specifiers: string[],
  _baseDir?: string,
  allow: readonly string[] = TRUSTED_PLUGIN_PACKAGES
): Promise<MstrmndPlugin[]> {
  // Validate the whole set before importing anything (no partial side effects).
  for (const spec of specifiers) assertTrusted(spec, allow);
  const plugins: MstrmndPlugin[] = [];
  for (const spec of specifiers) {
    const target = spec;
    let mod: Record<string, unknown>;
    try {
      mod = (await import(target)) as Record<string, unknown>;
    } catch (err) {
      throw new PluginDefinitionError(
        `failed to load plugin ${spec}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    const candidate = mod.default ?? mod.plugin;
    if (!isMstrmndPlugin(candidate)) {
      throw new PluginDefinitionError(
        `plugin ${spec} must default-export a value created with definePlugin()`
      );
    }
    plugins.push(candidate);
  }
  return plugins;
}

export function pluginsFromEnv(
  env: Record<string, string | undefined>,
  baseDir?: string
): Promise<MstrmndPlugin[]> {
  return loadPlugins(list(env[PLUGINS_ENV]), baseDir);
}

export function grantsFromEnv(env: Record<string, string | undefined>): PluginGrants {
  return {
    network: list(env[PLUGIN_NETWORK_ENV]),
    credentials: list(env[PLUGIN_CREDENTIALS_ENV]),
  };
}
