import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createRuntime } from "@mstrmnd/intelligence-core";
import { grantsFromEnv, pluginsFromEnv } from "@mstrmnd/plugin";
import { createMstrmndMcpServer } from "./register-tools";

export async function createMcpServer(): Promise<McpServer> {
  // The model provider is resolved lazily: only run_agent needs one, so a
  // missing MSTRMND_MODEL_PROVIDER must not take down every other tool. run_agent
  // fails closed with an isError tool result instead.
  const runtime = await createRuntime({ allowMissingVault: true, lazyProvider: true });
  const plugins = await pluginsFromEnv(process.env, runtime.config.repoRoot);
  console.error(
    `MSTRMND MCP: runtime ready — memory=${runtime.memory.size} doctrine=${runtime.context.doctrineRef ?? "none"} company=${runtime.context.company.name} model=lazy(${process.env.MSTRMND_MODEL_PROVIDER?.trim() || "unset"}) plugins=${plugins.map((p) => `${p.id}@${p.version}`).join(",") || "none"}`
  );
  return createMstrmndMcpServer(() => runtime, {
    plugins,
    grants: grantsFromEnv(process.env),
  });
}
