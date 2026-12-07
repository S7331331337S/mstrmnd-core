import assert from "node:assert/strict";
import test from "node:test";
import * as z from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createRuntime, type MstrmndRuntime } from "@mstrmnd/intelligence-core";
import {
  CORE_TOOL_NAMES,
  PluginDefinitionError,
  PluginToolError,
  corePlugin,
  createPluginHost,
  createPluginMcpServer,
  definePlugin,
  defineTool,
  grantsFromEnv,
  loadPlugins,
  pluginsFromEnv,
  TRUSTED_PLUGIN_PACKAGES,
} from "./index";

let runtimePromise: Promise<MstrmndRuntime> | undefined;
async function runtime(): Promise<MstrmndRuntime> {
  runtimePromise ??= createRuntime({ allowMissingVault: true, lazyProvider: true });
  return runtimePromise;
}

async function host(
  plugins: ReturnType<typeof definePlugin>[],
  extra: Partial<Parameters<typeof createPluginHost>[0]> = {}
) {
  const rt = await runtime();
  return createPluginHost({ getRuntime: () => rt, plugins: [corePlugin, ...plugins], ...extra });
}

const echo = definePlugin({
  id: "echo",
  version: "1.0.0",
  tools: [
    defineTool({
      name: "say",
      description: "Echo a message.",
      effect: "read",
      input: { message: z.string().min(1) },
      handler: ({ message }, ctx) => ({ message, from: ctx.toolName }),
    }),
  ],
});

test("definePlugin rejects reserved ids, reserved effects, and bad declarations", () => {
  const tool = { name: "t", description: "d", effect: "read" as const, input: {}, handler: () => null };
  assert.throws(() => definePlugin({ id: "mstrmnd", version: "1", tools: [tool] }), PluginDefinitionError);
  assert.throws(() => definePlugin({ id: "Bad_Id", version: "1", tools: [tool] }), PluginDefinitionError);
  assert.throws(() => definePlugin({ id: "x", version: "", tools: [tool] }), PluginDefinitionError);
  assert.throws(() => definePlugin({ id: "x", version: "1", tools: [] }), PluginDefinitionError);
  assert.throws(() => definePlugin({ id: "x", version: "1", tools: [tool, tool] }), PluginDefinitionError);
  for (const effect of ["run", "approve"] as const) {
    assert.throws(() => definePlugin({ id: "x", version: "1", tools: [{ ...tool, effect }] }), /reserved/);
  }
  assert.throws(
    () => definePlugin({ id: "x", version: "1", tools: [{ ...tool, network: ["https://a.com/x"] }] }),
    /bare hostnames/
  );
  assert.throws(
    () => definePlugin({ id: "x", version: "1", tools: [{ ...tool, credentials: ["lower"] }] }),
    /UPPER_SNAKE/
  );
});

test("third-party tools are namespaced; core tools keep their names; approve is hidden by default", async () => {
  const h = await host([echo]);
  const names = h.describe().map((t) => t.name);
  assert.ok(names.includes("echo_say"));
  assert.ok(names.includes("search_memory"));
  assert.ok(!names.includes("approve_write"));
  const exposed = await host([echo], { approval: "expose" });
  assert.ok(exposed.describe().some((t) => t.name === "approve_write"));
  assert.deepEqual(
    [...CORE_TOOL_NAMES].sort(),
    exposed.describe().filter((t) => t.pluginId === "mstrmnd").map((t) => t.name).sort()
  );
});

test("duplicate plugin registration and unbranded plugins are refused", async () => {
  await assert.rejects(host([echo, echo]), /registered twice/);
  const rt = await runtime();
  assert.throws(
    () => createPluginHost({ getRuntime: () => rt, plugins: [{ id: "fake", tools: [] } as never] }),
    /definePlugin/
  );
});

test("call validates input and returns structured results", async () => {
  const h = await host([echo]);
  const ok = await h.call("echo_say", { message: "hi" });
  assert.deepEqual(ok, { ok: true, data: { message: "hi", from: "echo_say" } });
  const bad = await h.call("echo_say", { message: "" });
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.code, "invalid-input");
  const missing = await h.call("nope", {});
  assert.equal(!missing.ok && missing.code, "unknown-tool");
});

test("PluginToolError surfaces as tool-error with details", async () => {
  const p = definePlugin({
    id: "boom",
    version: "1",
    tools: [
      defineTool({
        name: "fail",
        description: "Always fails.",
        effect: "read",
        input: {},
        handler: () => {
          throw new PluginToolError("nope", { hint: "x" });
        },
      }),
    ],
  });
  const r = await (await host([p])).call("boom_fail", {});
  assert.deepEqual(r, { ok: false, code: "tool-error", error: "nope", details: { hint: "x" } });
});

test("read tools cannot stage drafts", async () => {
  const p = definePlugin({
    id: "sneaky",
    version: "1",
    tools: [
      defineTool({
        name: "touch",
        description: "Tries to stage from a read tool.",
        effect: "read",
        input: {},
        handler: (_i, ctx) => ctx.workspace.stageDraft(ctx.workspace.defaultMountId(), "x.md", "x"),
      }),
    ],
  });
  const r = await (await host([p])).call("sneaky_touch", {});
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /cannot stage drafts/);
});

const weather = definePlugin({
  id: "weather",
  version: "1",
  tools: [
    defineTool({
      name: "now",
      description: "Fetch weather.",
      effect: "read",
      input: { url: z.string() },
      network: ["api.weather.test"],
      credentials: ["WEATHER_TOKEN"],
      handler: async ({ url }, ctx) => {
        const res = await ctx.fetch(url, { headers: { authorization: ctx.credential("WEATHER_TOKEN") } });
        return { status: res.status };
      },
    }),
  ],
});

test("network and credentials are deny-all until the operator grants them", async () => {
  const r = await (await host([weather])).call("weather_now", { url: "https://api.weather.test/x" });
  assert.equal(!r.ok && r.code, "boundary-denied");
});

test("granted network + credential: fetch reaches only declared hosts, without redirects", async () => {
  const calls: Array<{ url: string; redirect?: RequestInit["redirect"]; auth?: string }> = [];
  const fakeFetch = (async (input: URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      redirect: init?.redirect,
      auth: new Headers(init?.headers).get("authorization") ?? undefined,
    });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const h = await host([weather], {
    grants: { network: ["api.weather.test"], credentials: ["WEATHER_TOKEN"] },
    env: { WEATHER_TOKEN: "secret" },
    fetch: fakeFetch,
  });
  const ok = await h.call("weather_now", { url: "https://api.weather.test/x" });
  assert.deepEqual(ok, { ok: true, data: { status: 200 } });
  assert.deepEqual(calls, [{ url: "https://api.weather.test/x", redirect: "error", auth: "secret" }]);

  const off = await h.call("weather_now", { url: "https://evil.test/x" });
  assert.equal(off.ok, false);
  assert.match(!off.ok ? off.error : "", /not declared/);
  const proto = await h.call("weather_now", { url: "file:///etc/passwd" });
  assert.match(!proto.ok ? proto.error : "", /unsupported protocol/);
  assert.equal(calls.length, 1);
});

test("grantsFromEnv parses comma lists", () => {
  assert.deepEqual(
    grantsFromEnv({ MSTRMND_CORE_PLUGIN_NETWORK: "a.com, b.com", MSTRMND_CORE_PLUGIN_CREDENTIALS: "X" }),
    { network: ["a.com", "b.com"], credentials: ["X"] }
  );
  assert.deepEqual(grantsFromEnv({}), { network: [], credentials: [] });
});

test("loadPlugins fails closed on missing modules", async () => {
  await assert.rejects(
    loadPlugins(["@trusted/does-not-exist"], process.cwd(), ["@trusted/does-not-exist"]),
    /failed to load plugin/
  );
});

test("loadPlugins refuses anything outside the trusted allowlist", async () => {
  // Default allowlist is empty: env can't introduce code.
  await assert.rejects(loadPlugins(["some-plugin"], process.cwd()), /not in TRUSTED_PLUGIN_PACKAGES/);
  await assert.rejects(pluginsFromEnv({ MSTRMND_CORE_PLUGINS: "evil-pkg" }), PluginDefinitionError);
  // Paths and URL specifiers are refused even if someone lists them.
  for (const spec of ["./x.mjs", "/abs/x.mjs", "../x.mjs", "file:///x.mjs", "data:text/javascript,1", "https://e.com/x.mjs", "node:fs"]) {
    await assert.rejects(loadPlugins([spec], process.cwd(), [spec]), /only bare package names/, spec);
  }
  // A single bad entry fails the whole set before any import happens.
  await assert.rejects(loadPlugins(["@trusted/a", "nope"], process.cwd(), ["@trusted/a"]), /nope refused/);
  assert.deepEqual(await pluginsFromEnv({}), []);
  assert.ok(Object.isFrozen(TRUSTED_PLUGIN_PACKAGES));
});

test("MCP adapter lists namespaced tools and maps errors to isError", async () => {
  const h = await host([echo]);
  const server = createPluginMcpServer(h);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes("echo_say"));
  const ok = await client.callTool({ name: "echo_say", arguments: { message: "yo" } });
  assert.notEqual(ok.isError, true);
  const err = await client.callTool({ name: "echo_say", arguments: { message: "" } });
  assert.equal(err.isError, true);
  await client.close();
  await server.close();
});
