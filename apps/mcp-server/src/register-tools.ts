import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MstrmndRuntime } from "@mstrmnd/intelligence-core";
import {
  CORE_TOOL_NAMES,
  corePlugin,
  createPluginHost,
  createPluginMcpServer,
  mountMcp,
  type MstrmndPlugin,
  type PluginGrants,
} from "@mstrmnd/plugin";

export const MCP_TOOL_IDS = CORE_TOOL_NAMES;

export interface MstrmndMcpOptions {
  plugins?: MstrmndPlugin[];
  grants?: PluginGrants;
  /** Default "expose": the MCP client is the operator's own harness. */
  approval?: "expose" | "hide";
}

function host(getRuntime: () => MstrmndRuntime, opts: MstrmndMcpOptions) {
  return createPluginHost({
    getRuntime,
    plugins: [corePlugin, ...(opts.plugins ?? [])],
    grants: opts.grants,
    approval: opts.approval ?? "expose",
  });
}

export function createMstrmndMcpServer(
  getRuntime: () => MstrmndRuntime,
  opts: MstrmndMcpOptions = {}
): McpServer {
  return createPluginMcpServer(host(getRuntime, opts));
}

export function registerMstrmndTools(
  server: McpServer,
  getRuntime: () => MstrmndRuntime,
  opts: MstrmndMcpOptions = {}
): void {
  mountMcp(server, host(getRuntime, opts));
}
