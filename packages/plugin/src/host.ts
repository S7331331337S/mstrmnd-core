import * as z from "zod";
import {
  evaluateBoundaryAction,
  listAgentSpecs,
  operatorZeroBoundary,
  type MstrmndRuntime,
} from "@mstrmnd/intelligence-core";
import type { BoundaryAction, ThreatBoundary } from "@mstrmnd/schemas";
import {
  CORE_PLUGIN_ID,
  PluginDefinitionError,
  PluginToolError,
  isMstrmndPlugin,
  isTrustedPlugin,
  type MstrmndPlugin,
  type PluginContext,
  type ToolDefinition,
  type ToolEffect,
} from "./define";

export interface PluginGrants {
  /** Hostnames the operator allows plugin tools to reach. Empty = deny-all. */
  network?: string[];
  /** Env var names the operator allows plugin tools to read. Empty = none. */
  credentials?: string[];
}

export interface PluginHostOptions {
  getRuntime: () => MstrmndRuntime;
  plugins: MstrmndPlugin[];
  /**
   * `approve` tools (core `approve_write`) publish drafts. Only expose them on a
   * transport where the caller is the operator. Default: hide.
   */
  approval?: "expose" | "hide";
  grants?: PluginGrants;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

export interface HostedTool {
  name: string;
  pluginId: string;
  pluginVersion: string;
  trusted: boolean;
  definition: ToolDefinition;
}

export interface ToolDescriptor {
  name: string;
  pluginId: string;
  pluginVersion: string;
  description: string;
  effect: ToolEffect;
  tags: string[];
  network: string[];
  credentials: string[];
  inputSchema: Record<string, unknown>;
}

export type ToolErrorCode = "unknown-tool" | "invalid-input" | "boundary-denied" | "tool-error";

export type ToolCallResult =
  | { ok: true; data: unknown }
  | { ok: false; code: ToolErrorCode; error: string; details?: Record<string, unknown> };

export interface PluginHost {
  tools(): HostedTool[];
  describe(): ToolDescriptor[];
  call(name: string, args: unknown): Promise<ToolCallResult>;
  boundary(): ThreatBoundary;
}

function exposedName(plugin: MstrmndPlugin, tool: ToolDefinition, trusted: boolean): string {
  return trusted && plugin.id === CORE_PLUGIN_ID ? tool.name : `${plugin.id}_${tool.name}`;
}

function clean(list: string[] | undefined): string[] {
  return [...new Set((list ?? []).map((s) => s.trim()).filter(Boolean))];
}

function denied(error: string): ToolCallResult {
  return { ok: false, code: "boundary-denied", error };
}

/**
 * Transport-neutral registry. Every adapter (MCP, REST, harness manifests)
 * goes through `call`, so validation, boundary checks, and the approval rule
 * are enforced once regardless of how the tool is reached.
 */
export function createPluginHost(opts: PluginHostOptions): PluginHost {
  const approval = opts.approval ?? "hide";
  const grants = { network: clean(opts.grants?.network), credentials: clean(opts.grants?.credentials) };
  const env = opts.env ?? process.env;
  const doFetch = opts.fetch ?? globalThis.fetch;

  const hosted = new Map<string, HostedTool>();
  const pluginIds = new Set<string>();
  for (const plugin of opts.plugins) {
    if (!isMstrmndPlugin(plugin)) {
      throw new PluginDefinitionError("plugins must be created with definePlugin()");
    }
    if (pluginIds.has(plugin.id)) {
      throw new PluginDefinitionError(`plugin "${plugin.id}" is registered twice`);
    }
    pluginIds.add(plugin.id);
    const trusted = isTrustedPlugin(plugin);
    for (const definition of plugin.tools) {
      if (definition.effect === "approve" && approval !== "expose") continue;
      const name = exposedName(plugin, definition, trusted);
      if (hosted.has(name)) {
        throw new PluginDefinitionError(`tool name collision: ${name}`);
      }
      hosted.set(name, {
        name,
        pluginId: plugin.id,
        pluginVersion: plugin.version,
        trusted,
        definition,
      });
    }
  }

  function boundary(): ThreatBoundary {
    const mounts = opts.getRuntime().workspace.listMounts();
    return {
      ...operatorZeroBoundary({
        toolsAllowlist: [...hosted.keys()],
        filesystemScope: mounts.map((m) => ({ mountId: m.id, pathPrefix: "" })),
        workflowId: "plugin-host",
      }),
      id: "plugin-host",
      networkAllowlist: grants.network,
      credentialAllowlist: grants.credentials,
      reason: "Plugin host: deny-all egress and credentials unless the operator grants them",
    };
  }

  /** Allow, or a denial reason. `require-approval` is satisfied only by staging. */
  function check(tool: HostedTool, action: Omit<BoundaryAction, "toolId">): string | null {
    const decision = evaluateBoundaryAction(boundary(), { toolId: tool.name, ...action });
    if (decision.outcome === "deny") return decision.reason;
    if (decision.outcome === "require-approval" && tool.definition.effect !== "stage") {
      return `${decision.reason}; declare effect "stage" and write through ctx.workspace.stageDraft`;
    }
    return null;
  }

  function context(tool: HostedTool, runtime: MstrmndRuntime): PluginContext {
    const def = tool.definition;
    const declaredNetwork = clean(def.network);
    const declaredCredentials = new Set(def.credentials ?? []);
    const defaultMountId = () => runtime.workspace.listMounts()[0]?.id ?? "vault";

    return {
      pluginId: tool.pluginId,
      toolName: tool.name,
      identity: runtime.identity,
      context: runtime.context,
      memory: {
        search: (query, limit = 10) => runtime.memory.search(query).memories.slice(0, limit),
        get: (id) => runtime.memory.get(id),
      },
      workspace: {
        mounts: () => runtime.workspace.listMounts().map((m) => ({ id: m.id, label: m.label })),
        defaultMountId,
        list: (mountId, path = "") => runtime.workspace.list(mountId, path),
        read: (mountId, path, maxBytes) => runtime.workspace.read(mountId, path, maxBytes),
        stageDraft: async (mountId, path, content) => {
          if (def.effect !== "stage") {
            throw new PluginToolError(`tool ${tool.name} has effect "${def.effect}" and cannot stage drafts`);
          }
          return runtime.workspace.stageDraft(mountId, path, content);
        },
      },
      agents: { list: () => listAgentSpecs() },
      fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.protocol !== "https:" && url.protocol !== "http:") {
          throw new PluginToolError(`fetch denied: unsupported protocol ${url.protocol}`);
        }
        const host = url.hostname.toLowerCase();
        const declared = declaredNetwork.some((d) => host === d || host.endsWith(`.${d}`));
        if (!declared) {
          throw new PluginToolError(`fetch denied: ${host} is not declared in tool.network`);
        }
        const reason = check(tool, { networkDestinations: [url.href] });
        if (reason) throw new PluginToolError(`fetch denied: ${reason}`);
        return doFetch(url, { ...init, redirect: "error" });
      },
      credential: (id) => {
        if (!declaredCredentials.has(id)) {
          throw new PluginToolError(`credential ${id} is not declared in tool.credentials`);
        }
        const reason = check(tool, { credentialIds: [id] });
        if (reason) throw new PluginToolError(`credential denied: ${reason}`);
        const value = env[id];
        if (!value) throw new PluginToolError(`credential ${id} is granted but not set`);
        return value;
      },
    };
  }

  async function call(name: string, args: unknown): Promise<ToolCallResult> {
    const tool = hosted.get(name);
    if (!tool) return { ok: false, code: "unknown-tool", error: `unknown tool: ${name}` };

    const parsed = z.object(tool.definition.input).safeParse(args ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        code: "invalid-input",
        error: `invalid input for ${name}`,
        details: {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      };
    }

    let runtime: MstrmndRuntime;
    try {
      runtime = opts.getRuntime();
    } catch (err) {
      return { ok: false, code: "tool-error", error: err instanceof Error ? err.message : String(err) };
    }

    if (!tool.trusted) {
      // Declarations are checked up front so a plugin that needs an ungranted
      // host or secret fails before doing any work.
      const reason = check(tool, {
        networkDestinations: tool.definition.network,
        credentialIds: tool.definition.credentials,
      });
      if (reason) return denied(reason);
    }

    try {
      const data = await tool.definition.handler(
        parsed.data,
        context(tool, runtime),
        tool.trusted ? { runtime } : undefined
      );
      return { ok: true, data };
    } catch (err) {
      if (err instanceof PluginToolError) {
        return { ok: false, code: "tool-error", error: err.message, details: err.details };
      }
      return { ok: false, code: "tool-error", error: err instanceof Error ? err.message : String(err) };
    }
  }

  return {
    tools: () => [...hosted.values()],
    describe: () =>
      [...hosted.values()].map((t) => ({
        name: t.name,
        pluginId: t.pluginId,
        pluginVersion: t.pluginVersion,
        description: t.definition.description,
        effect: t.definition.effect,
        tags: t.definition.tags ?? [],
        network: clean(t.definition.network),
        credentials: [...(t.definition.credentials ?? [])],
        inputSchema: z.toJSONSchema(z.object(t.definition.input)) as Record<string, unknown>,
      })),
    call,
    boundary,
  };
}
