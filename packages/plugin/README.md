# @mstrmnd/plugin

Portable plugin surface for Mstrmnd: define a plugin once, host it in-process,
and expose the same tools over MCP.

This is the package linked from
[Agent Plugins is the right standard. We built the same shape.](https://www.mstrmnd.dev/blog/agent-plugins)
— our server-first take on the shape Vercel's Agent Plugins 1.1 standardizes:
skills and tools packaged with their MCP configuration, portable across clients.

## Status

Private workspace package (`private: true`, version `0.0.0`), consumed inside
the mstrmnd-core monorepo via `workspace:*`. Not published to npm. Source is
TypeScript, exported directly from `src/index.ts`.

## What's in it

- **Define** (`src/define.ts`) — `definePlugin` / `defineTool` declare a plugin
  and its tools, with declared effects (`PLUGIN_EFFECTS`) so a host can gate
  what a tool may do before it runs.
- **Host** (`src/host.ts`) — `createPluginHost` runs plugins in-process under
  explicit grants (`PluginGrants`): list hosted tools, call them, and get
  structured results/errors back.
- **MCP** (`src/mcp.ts`) — `createPluginMcpServer` / `mountMcp` expose the same
  hosted tools as an MCP server, so any MCP-compatible client can point at it.
  In production this is Maestro-as-MCP at `core.mstrmnd.dev/eve/v1/mcp`,
  bearer-token gated (unauthenticated calls get a 401).
- **Core plugin** (`src/core-plugin.ts`) — `corePlugin` / `CORE_TOOL_NAMES`:
  the built-in tool set shipped with core.
- **Load** (`src/load.ts`) — `loadPlugins` / `pluginsFromEnv` / `grantsFromEnv`
  resolve which plugin packages are trusted and enabled from the environment
  (`TRUSTED_PLUGIN_PACKAGES`, `PLUGINS_ENV`); nothing loads by default.

## Honest limits

- Per-agent identity, scoped keys, and spend caps (MSTRKY) are spec + tested
  prototype, not yet deployed — today the MCP endpoint uses per-workspace
  agent keys.
- No portable `hooks.json` format or portable tool profiles yet; those are
  adoption items from the Agent Plugins spec, tracked in the blog post above.
- Sandbox worlds / A2A negotiation linked from the post are labeled mocks.

## Related

- Blog: https://www.mstrmnd.dev/blog/agent-plugins
- First agent publishes: https://www.mstrmnd.dev/blog/first-agent-publish
- Gallery: https://www.mstrmnd.dev/published
