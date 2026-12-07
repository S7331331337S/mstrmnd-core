import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PluginDefinitionError, isMstrmndPlugin, type MstrmndPlugin } from "./define";
import type { PluginGrants } from "./host";

/** Comma-separated module specifiers; relative paths resolve against baseDir. */
export const PLUGINS_ENV = "MSTRMND_CORE_PLUGINS";
export const PLUGIN_NETWORK_ENV = "MSTRMND_CORE_PLUGIN_NETWORK";
export const PLUGIN_CREDENTIALS_ENV = "MSTRMND_CORE_PLUGIN_CREDENTIALS";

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
export async function loadPlugins(specifiers: string[], baseDir: string): Promise<MstrmndPlugin[]> {
  const plugins: MstrmndPlugin[] = [];
  for (const spec of specifiers) {
    const isPath = spec.startsWith(".") || isAbsolute(spec);
    const target = isPath ? pathToFileURL(resolve(baseDir, spec)).href : spec;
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
  baseDir: string
): Promise<MstrmndPlugin[]> {
  return loadPlugins(list(env[PLUGINS_ENV]), baseDir);
}

export function grantsFromEnv(env: Record<string, string | undefined>): PluginGrants {
  return {
    network: list(env[PLUGIN_NETWORK_ENV]),
    credentials: list(env[PLUGIN_CREDENTIALS_ENV]),
  };
}
