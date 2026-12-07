import { listAgentSpecs } from "@mstrmnd/intelligence-core";
import type { MstrmndRuntime } from "@mstrmnd/intelligence-core";
import type { ToolDescriptor } from "@mstrmnd/plugin";

export function publicBaseUrl(reqHost?: string): string {
  const fromEnv = process.env.MSTRMND_PUBLIC_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const port = process.env.PORT ?? "8080";
  if (reqHost) return `http://${reqHost}`;
  return `http://127.0.0.1:${port}`;
}

/** A2A-style agent card so ADK / other harnesses can discover the layer. */
export function agentCard(runtime: MstrmndRuntime, baseUrl: string, tools: ToolDescriptor[]) {
  return {
    protocolVersion: "0.2.9",
    name: "MSTRMND",
    description:
      "Model-agnostic Operator Zero intelligence layer — context, memory, workspace, policy-gated runs.",
    url: `${baseUrl}/v1/runs`,
    provider: {
      organization: runtime.context.company.name,
      url: baseUrl,
    },
    version: "0.2.0",
    documentationUrl: `${baseUrl}/adk`,
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["application/json"],
    skills: tools.map((t) => ({
      id: t.name,
      name: t.name,
      description: t.description,
      tags: t.tags,
      inputModes: ["application/json"],
      outputModes: ["application/json"],
    })),
  };
}

export function adkManifest(runtime: MstrmndRuntime, baseUrl: string, tools: ToolDescriptor[]) {
  const pin = runtime.context.doctrineRef;
  return {
    schemaVersion: "1.0.0",
    name: "mstrmnd-adk",
    description:
      "MSTRMND agent development kit surface — transports, agents, tools, doctrine pin.",
    doctrineRef: pin,
    company: runtime.context.company.name,
    operator: runtime.context.operator.displayName,
    provider: runtime.provider.id,
    transports: {
      api: `${baseUrl}/v1`,
      mcpHttp: `${baseUrl}/mcp`,
      mcpStdio: {
        command: "pnpm",
        args: ["--filter", "@mstrmnd/mcp-server", "start"],
      },
      cli: {
        command: "pnpm",
        args: ["hermes", "--", "--dry-run"],
      },
      vercelCli: "vercel",
      githubCli: "gh",
      stackTools: `${baseUrl}/v1/tools`,
      adk: `${baseUrl}/adk`,
      agentCard: `${baseUrl}/.well-known/agent.json`,
    },
    agents: listAgentSpecs(),
    plugins: `${baseUrl}/v1/plugins`,
    tools: tools.map((t) => ({
      id: t.name,
      plugin: t.pluginId,
      effect: t.effect,
      description: t.description,
      tags: t.tags,
      inputSchema: t.inputSchema,
    })),
    approval: {
      writes: "draft-then-approve",
      apiRuns: "deny-publish",
      approveHeader: "X-MSTRMND-APPROVE",
    },
  };
}
