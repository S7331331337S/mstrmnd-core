import type * as z from "zod";
import type {
  ContextPack,
  IdentityModel,
  MemoryNode,
  WorkspaceNode,
} from "@mstrmnd/schemas";
import type {
  MstrmndRuntime,
  WorkspaceDraft,
  listAgentSpecs,
} from "@mstrmnd/intelligence-core";

/**
 * What a tool is allowed to do. Third-party plugins may only declare
 * `read` or `stage`; `run` and `approve` are reserved for the trusted core.
 */
export type ToolEffect = "read" | "stage" | "run" | "approve";
export const PLUGIN_EFFECTS: readonly ToolEffect[] = ["read", "stage"];

export const CORE_PLUGIN_ID = "mstrmnd";
const PLUGIN_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TOOL_NAME = /^[a-z][a-z0-9_]{0,47}$/;
const CREDENTIAL_ID = /^[A-Z][A-Z0-9_]{0,63}$/;
const PLUGIN_BRAND = Symbol.for("mstrmnd.plugin/v1");

/** Narrow, policy-checked view of the runtime handed to every plugin tool. */
export interface PluginContext {
  pluginId: string;
  /** Exposed tool name (namespaced for third-party plugins). */
  toolName: string;
  identity: IdentityModel;
  context: ContextPack;
  memory: {
    search(query: string, limit?: number): MemoryNode[];
    get(idOrTitle: string): MemoryNode | undefined;
  };
  workspace: {
    mounts(): Array<{ id: string; label?: string }>;
    defaultMountId(): string;
    list(mountId: string, path?: string): Promise<WorkspaceNode[]>;
    read(
      mountId: string,
      path: string,
      maxBytes?: number
    ): ReturnType<MstrmndRuntime["workspace"]["read"]>;
    /** Only available to `stage` tools. Never publishes the target. */
    stageDraft(mountId: string, path: string, content: string): Promise<WorkspaceDraft>;
  };
  agents: { list(): ReturnType<typeof listAgentSpecs> };
  /** Egress limited to hosts the tool declares AND the operator grants. Redirects are refused. */
  fetch(input: string | URL, init?: RequestInit): Promise<Response>;
  /** Secret value for a credential the tool declares AND the operator grants. */
  credential(id: string): string;
}

export interface ToolDefinition<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  description: string;
  effect: ToolEffect;
  input: S;
  tags?: string[];
  /** Hostnames this tool may reach via `ctx.fetch` (subdomains included). */
  network?: string[];
  /** Env var names this tool may read via `ctx.credential`. */
  credentials?: string[];
  handler: (
    input: z.infer<z.ZodObject<S>>,
    ctx: PluginContext,
    trusted?: TrustedHandle
  ) => unknown | Promise<unknown>;
}

/** Only the core plugin receives this. It carries the raw runtime. */
export interface TrustedHandle {
  runtime: MstrmndRuntime;
}

export interface MstrmndPlugin {
  readonly id: string;
  readonly version: string;
  readonly description?: string;
  readonly tools: readonly ToolDefinition[];
  readonly [PLUGIN_BRAND]: true;
}

export interface PluginDefinition {
  id: string;
  version: string;
  description?: string;
  tools: ToolDefinition<any>[];
}

/** Thrown by a handler to return a structured tool error (`{ error, ...details }`). */
export class PluginToolError extends Error {
  constructor(
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "PluginToolError";
  }
}

export class PluginDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PluginDefinitionError";
  }
}

/** Typed helper so handler inputs are inferred from the zod shape. */
export function defineTool<S extends z.ZodRawShape>(tool: ToolDefinition<S>): ToolDefinition<S> {
  return tool;
}

const trustedPlugins = new WeakSet<MstrmndPlugin>();

function validate(def: PluginDefinition, trusted: boolean): void {
  if (!PLUGIN_ID.test(def.id) || def.id.length > 32) {
    throw new PluginDefinitionError(
      `plugin id "${def.id}" must be lowercase kebab-case (max 32 chars)`
    );
  }
  if (!trusted && def.id === CORE_PLUGIN_ID) {
    throw new PluginDefinitionError(`plugin id "${CORE_PLUGIN_ID}" is reserved`);
  }
  if (!def.version?.trim()) {
    throw new PluginDefinitionError(`plugin ${def.id}: version is required`);
  }
  if (!Array.isArray(def.tools) || def.tools.length === 0) {
    throw new PluginDefinitionError(`plugin ${def.id}: at least one tool is required`);
  }
  const seen = new Set<string>();
  for (const tool of def.tools) {
    const where = `plugin ${def.id} tool "${tool.name}"`;
    if (!TOOL_NAME.test(tool.name)) {
      throw new PluginDefinitionError(`${where}: name must match ${TOOL_NAME}`);
    }
    if (seen.has(tool.name)) throw new PluginDefinitionError(`${where}: duplicate name`);
    seen.add(tool.name);
    if (!tool.description?.trim()) {
      throw new PluginDefinitionError(`${where}: description is required`);
    }
    if (typeof tool.handler !== "function") {
      throw new PluginDefinitionError(`${where}: handler must be a function`);
    }
    if (!tool.input || typeof tool.input !== "object") {
      throw new PluginDefinitionError(`${where}: input must be a zod raw shape`);
    }
    if (!trusted && !PLUGIN_EFFECTS.includes(tool.effect)) {
      throw new PluginDefinitionError(
        `${where}: effect "${tool.effect}" is reserved for the core plugin (allowed: ${PLUGIN_EFFECTS.join(", ")})`
      );
    }
    for (const host of tool.network ?? []) {
      if (typeof host !== "string" || !host.trim() || host.includes("/") || host.includes("*")) {
        throw new PluginDefinitionError(`${where}: network entries must be bare hostnames`);
      }
    }
    for (const id of tool.credentials ?? []) {
      if (!CREDENTIAL_ID.test(id)) {
        throw new PluginDefinitionError(`${where}: credential "${id}" must be an UPPER_SNAKE env var name`);
      }
    }
  }
}

function build(def: PluginDefinition): MstrmndPlugin {
  return Object.freeze({
    id: def.id,
    version: def.version,
    description: def.description,
    tools: Object.freeze(def.tools.map((t) => Object.freeze({ ...t }))) as readonly ToolDefinition[],
    [PLUGIN_BRAND]: true as const,
  });
}

/** Define a third-party plugin. Validated eagerly; invalid plugins throw. */
export function definePlugin(def: PluginDefinition): MstrmndPlugin {
  validate(def, false);
  return build(def);
}

/** @internal Used only by the core plugin in this package. Not exported from index. */
export function defineTrustedPlugin(def: PluginDefinition): MstrmndPlugin {
  validate(def, true);
  const plugin = build(def);
  trustedPlugins.add(plugin);
  return plugin;
}

export function isTrustedPlugin(plugin: MstrmndPlugin): boolean {
  return trustedPlugins.has(plugin);
}

export function isMstrmndPlugin(value: unknown): value is MstrmndPlugin {
  return (
    !!value &&
    typeof value === "object" &&
    (value as Record<symbol, unknown>)[PLUGIN_BRAND] === true
  );
}
