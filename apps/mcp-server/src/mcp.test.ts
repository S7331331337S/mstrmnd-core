import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "./mcp";

const KEYS = [
  "MSTRMND_MODEL_PROVIDER",
  "MSTRMND_ALLOW_ECHO",
  "NODE_ENV",
  "MSTRMND_MODEL",
  "MSTRMND_MODEL_FALLBACKS",
  "AI_GATEWAY_API_KEY",
  "AI_GATEWAY",
  "VERCEL_OIDC_TOKEN",
] as const;

/** Well-formed, unexpired JWT so @vercel/oidc accepts the keyless path. */
function testOidcToken(): string {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

async function withEnv(env: Partial<Record<(typeof KEYS)[number], string>>, fn: (client: Client) => Promise<void>) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const realFetch = globalThis.fetch;
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  try {
    const server = await createMcpServer(); // must not throw with no provider
    await Promise.all([server.connect(serverT), client.connect(clientT)]);
    await fn(client);
    await client.close();
    await server.close();
  } finally {
    globalThis.fetch = realFetch;
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function text(result: unknown): string {
  const c = (result as { content: Array<{ type: string; text?: string }> }).content;
  return c.map((x) => x.text ?? "").join("");
}

test("no provider set (NODE_ENV unset): createMcpServer works and non-model tools still answer", () =>
  withEnv({}, async (client) => {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(tools.includes("run_agent"));

    const agents = await client.callTool({ name: "list_agents", arguments: {} });
    assert.notEqual(agents.isError, true);
    assert.match(text(agents), /operator-agent/);

    const ctx = await client.callTool({ name: "get_context", arguments: {} });
    assert.notEqual(ctx.isError, true);

    const search = await client.callTool({ name: "search_memory", arguments: { query: "mstrmnd" } });
    assert.notEqual(search.isError, true);

    const ws = await client.callTool({ name: "list_workspace", arguments: {} });
    assert.notEqual(ws.isError, true);
  }));

test("no provider set: run_agent returns an isError tool result naming MSTRMND_MODEL_PROVIDER (no crash)", () =>
  withEnv({}, async (client) => {
    const res = await client.callTool({ name: "run_agent", arguments: { goal: "x", dryRun: true } });
    assert.equal(res.isError, true);
    assert.match(text(res), /MSTRMND_MODEL_PROVIDER/);
    // server still healthy afterwards
    const after = await client.callTool({ name: "list_agents", arguments: {} });
    assert.notEqual(after.isError, true);
  }));

test("echo under NODE_ENV=test: run_agent still works when a provider is explicitly selected", () =>
  withEnv({ NODE_ENV: "test", MSTRMND_MODEL_PROVIDER: "echo" }, async (client) => {
    const res = await client.callTool({ name: "run_agent", arguments: { goal: "hello", dryRun: true } });
    assert.notEqual(res.isError, true);
    assert.match(text(res), /"status"/);
  }));

test("MSTRMND_MODEL_PROVIDER=gateway: run_agent completes through a mocked Gateway (default boundary allows egress)", () =>
  withEnv(
    { MSTRMND_MODEL_PROVIDER: "gateway", VERCEL_OIDC_TOKEN: testOidcToken() },
    async (client) => {
      const models: string[] = [];
      globalThis.fetch = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        models.push(headers.get("ai-language-model-id") ?? "");
        return new Response(
          JSON.stringify({
            content: [{ type: "text", text: "gateway-ok" }],
            finishReason: "stop",
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            warnings: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch;

      const res = await client.callTool({ name: "run_agent", arguments: { goal: "hello", dryRun: true } });
      assert.notEqual(res.isError, true, text(res));
      assert.match(text(res), /"status": "succeeded"/);
      assert.match(text(res), /gateway-ok/);
      assert.ok(models.length >= 1, text(res));
      assert.equal(models[0], "google/gemini-2.5-flash");
    },
  ));
