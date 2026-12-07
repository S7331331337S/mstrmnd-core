import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PluginHost, ToolCallResult } from "./host";

export function toMcpResult(result: ToolCallResult) {
  if (result.ok) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result.data, null, 2) }],
    };
  }
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: result.error, code: result.code, ...result.details }),
      },
    ],
    isError: true,
  };
}

/** Register every hosted tool on an existing MCP server. */
export function mountMcp(server: McpServer, host: PluginHost): void {
  for (const tool of host.tools()) {
    server.registerTool(
      tool.name,
      { description: tool.definition.description, inputSchema: tool.definition.input },
      async (args: unknown) => toMcpResult(await host.call(tool.name, args))
    );
  }
}

export function createPluginMcpServer(
  host: PluginHost,
  info: { name?: string; version?: string } = {}
): McpServer {
  const server = new McpServer({ name: info.name ?? "mstrmnd", version: info.version ?? "0.2.0" });
  mountMcp(server, host);
  return server;
}
