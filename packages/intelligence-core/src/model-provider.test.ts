import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EchoProvider,
  GatewayProvider,
  DEFAULT_GATEWAY_FALLBACK,
  DEFAULT_GATEWAY_MODEL,
  GATEWAY_NETWORK_DESTINATION,
  gatewayFallbacks,
  gatewayModelId,
  isEchoAllowed,
  resolveModelProvider,
} from "./model-provider";

const KEYS = [
  "NODE_ENV",
  "VERCEL_ENV",
  "MSTRMND_ALLOW_ECHO",
  "MSTRMND_MODEL_PROVIDER",
  "MSTRMND_MODEL",
  "MSTRMND_MODEL_FALLBACKS",
  "MSTRMND_MODEL_NAME",
  "MSTRMND_MODEL_API_KEY",
  "MSTRMND_MODEL_CALL_BUDGET_USD",
  "OPENAI_API_KEY",
  "AI_GATEWAY_API_KEY",
  "AI_GATEWAY",
] as const;

/** Run `fn` with exactly the given env (all guard-relevant keys cleared first), then restore. */
async function withEnv(env: Partial<Record<(typeof KEYS)[number], string>>, fn: () => unknown | Promise<unknown>) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const realFetch = globalThis.fetch;
  try {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, env);
    await fn();
  } finally {
    globalThis.fetch = realFetch;
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const NOT_ALLOWED = /allowed only when NODE_ENV=test or MSTRMND_ALLOW_ECHO=1/;
const PROVIDERS = /echo \| openai \| openai-compatible \| gateway/;

function gatewayOk() {
  return new Response(
    JSON.stringify({
      content: [{ type: "text", text: "ok" }],
      finishReason: "stop",
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      warnings: [],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

type Captured = { url: string; headers: Headers; body: Record<string, unknown> };

function installGatewayFetch(
  handler: (req: Captured) => Response | Promise<Response>,
): { calls: Captured[] } {
  const calls: Captured[] = [];
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const req: Captured = {
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body ?? "{}")),
    };
    calls.push(req);
    return handler(req);
  }) as typeof fetch;
  return { calls };
}

test("NODE_ENV unset: echo fails closed and there is no default provider", () =>
  withEnv({}, () => {
    assert.equal(isEchoAllowed(), false);
    assert.throws(() => resolveModelProvider(), /must be configured explicitly/);
    assert.throws(() => resolveModelProvider("echo"), NOT_ALLOWED);
    assert.throws(() => resolveModelProvider(""), /must be configured explicitly/);
  }));

test("NODE_ENV=production: echo fails closed, no default", () =>
  withEnv({ NODE_ENV: "production" }, () => {
    assert.throws(() => resolveModelProvider(), /must be configured explicitly/);
    assert.throws(() => resolveModelProvider("echo"), NOT_ALLOWED);
  }));

test("VERCEL_ENV=preview fails closed for echo", () =>
  withEnv({ VERCEL_ENV: "preview" }, () => {
    assert.equal(isEchoAllowed(), false);
    assert.throws(() => resolveModelProvider("echo"), NOT_ALLOWED);
    assert.throws(() => resolveModelProvider(), /must be configured explicitly/);
  }));

test("VERCEL_ENV=production fails closed for echo", () =>
  withEnv({ VERCEL_ENV: "production" }, () => {
    assert.throws(() => resolveModelProvider("echo"), NOT_ALLOWED);
  }));

test("MSTRMND_ALLOW_ECHO=1 allows echo (when selected explicitly)", () =>
  withEnv({ MSTRMND_ALLOW_ECHO: "1", MSTRMND_MODEL_PROVIDER: "echo" }, async () => {
    const provider = resolveModelProvider();
    assert.ok(provider instanceof EchoProvider);
    assert.equal(await provider.complete([{ role: "user", content: "hello" }]), "[echo] hello");
  }));

test("MSTRMND_ALLOW_ECHO must be exactly '1'", () =>
  withEnv({ MSTRMND_ALLOW_ECHO: "true" }, () => {
    assert.equal(isEchoAllowed(), false);
    assert.throws(() => resolveModelProvider("echo"), NOT_ALLOWED);
  }));

test("NODE_ENV=test allows explicit echo but still has no default", () =>
  withEnv({ NODE_ENV: "test" }, async () => {
    assert.throws(() => resolveModelProvider(), /must be configured explicitly/);
    const provider = resolveModelProvider("echo");
    assert.ok(provider instanceof EchoProvider);
    assert.equal(await provider.complete([{ role: "user", content: "hello" }]), "[echo] hello");
  }));

test("unknown provider is rejected and lists accepted values", () =>
  withEnv({}, () => {
    assert.throws(() => resolveModelProvider("anthropic"), PROVIDERS);
    assert.throws(() => resolveModelProvider("anthropic"), /Unknown MSTRMND_MODEL_PROVIDER=anthropic/);
  }));

test("gateway is accepted without an API key and does not default on Vercel", () =>
  withEnv({ VERCEL_ENV: "preview" }, () => {
    assert.throws(() => resolveModelProvider(), /must be configured explicitly/);
    const provider = resolveModelProvider("gateway");
    assert.ok(provider instanceof GatewayProvider);
    assert.equal(provider.id, "gateway");
    assert.equal(provider.model, DEFAULT_GATEWAY_MODEL);
    assert.deepEqual(provider.fallbacks, [DEFAULT_GATEWAY_FALLBACK]);
    assert.deepEqual(provider.policy?.networkDestinations, [GATEWAY_NETWORK_DESTINATION]);
    assert.deepEqual(provider.policy?.credentialIds, []);
    assert.equal(process.env.AI_GATEWAY_API_KEY, undefined);
    assert.equal(process.env.AI_GATEWAY, undefined);
  }));

test("gateway policy declares a credential id only when a key is already set", () =>
  withEnv({ AI_GATEWAY_API_KEY: "test-key" }, () => {
    const provider = resolveModelProvider("gateway");
    assert.deepEqual(provider.policy?.credentialIds, ["ai-gateway-api-key"]);
  }));

test("MSTRMND_MODEL_PROVIDER=gateway resolves from env without a key", () =>
  withEnv({ MSTRMND_MODEL_PROVIDER: "gateway" }, () => {
    const provider = resolveModelProvider();
    assert.ok(provider instanceof GatewayProvider);
  }));

test("gatewayModelId and gatewayFallbacks honor env overrides and defaults", () =>
  withEnv({}, () => {
    assert.equal(gatewayModelId(), DEFAULT_GATEWAY_MODEL);
    assert.deepEqual(gatewayFallbacks(), [DEFAULT_GATEWAY_FALLBACK]);
  }));

test("MSTRMND_MODEL and MSTRMND_MODEL_FALLBACKS are passed through; primary is dropped from fallbacks", () =>
  withEnv(
    {
      MSTRMND_MODEL: "anthropic/claude-sonnet-5.5",
      MSTRMND_MODEL_FALLBACKS: " openai/gpt-oss-120b , ,anthropic/claude-sonnet-5.5 ",
    },
    () => {
      const provider = resolveModelProvider("gateway") as GatewayProvider;
      assert.equal(provider.model, "anthropic/claude-sonnet-5.5");
      assert.deepEqual(provider.fallbacks, ["openai/gpt-oss-120b"]);
    },
  ));

test("explicit empty MSTRMND_MODEL_FALLBACKS means no fallback", () =>
  withEnv({ MSTRMND_MODEL_FALLBACKS: "" }, () => {
    assert.deepEqual(gatewayFallbacks(), []);
    const provider = resolveModelProvider("gateway") as GatewayProvider;
    assert.deepEqual(provider.fallbacks, []);
  }));

test("gateway complete() sends the primary model id to AI Gateway", () =>
  withEnv({ AI_GATEWAY_API_KEY: "test-key" }, async () => {
    const { calls } = installGatewayFetch(() => gatewayOk());
    const provider = new GatewayProvider({
      model: "google/gemini-2.5-flash",
      fallbacks: ["openai/gpt-oss-120b"],
    });
    assert.equal(await provider.complete([{ role: "user", content: "hi" }]), "ok");
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /ai-gateway\.vercel\.sh/);
    assert.equal(calls[0].headers.get("ai-language-model-id"), "google/gemini-2.5-flash");
  }));

test("gateway complete() maps system ModelMessages to the instructions field", () =>
  withEnv({ AI_GATEWAY_API_KEY: "test-key" }, async () => {
    const { calls } = installGatewayFetch(() => gatewayOk());
    const provider = new GatewayProvider({
      model: "google/gemini-2.5-flash",
      fallbacks: [],
    });
    assert.equal(
      await provider.complete([
        { role: "system", content: "You are a test assistant." },
        { role: "user", content: "hi" },
      ]),
      "ok",
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].headers.get("ai-language-model-id"), "google/gemini-2.5-flash");
    const body = calls[0].body;
    const inst = (body.instructions ?? body.system) as string | undefined;
    assert.match(String(inst ?? JSON.stringify(body)), /You are a test assistant/);
    const msgs = body.messages as Array<{ role: string }> | undefined;
    if (msgs) {
      assert.equal(msgs.some((m) => m.role === "system"), false);
    }
  }));

test("gateway complete() uses the fallback model when the primary fails", () =>
  withEnv({ AI_GATEWAY_API_KEY: "test-key" }, async () => {
    const { calls } = installGatewayFetch((req) => {
      const id = req.headers.get("ai-language-model-id");
      if (id === "google/gemini-2.5-flash") {
        return new Response("primary down", { status: 500 });
      }
      return gatewayOk();
    });
    const provider = new GatewayProvider({
      model: "google/gemini-2.5-flash",
      fallbacks: ["openai/gpt-oss-120b"],
    });
    assert.equal(await provider.complete([{ role: "user", content: "hi" }]), "ok");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers.get("ai-language-model-id"), "google/gemini-2.5-flash");
    assert.equal(calls[1].headers.get("ai-language-model-id"), "openai/gpt-oss-120b");
  }));

test("gateway complete() errors when primary and fallback both fail", () =>
  withEnv({ AI_GATEWAY_API_KEY: "test-key" }, async () => {
    installGatewayFetch(() => new Response("down", { status: 503 }));
    const provider = new GatewayProvider({
      model: "google/gemini-2.5-flash",
      fallbacks: ["openai/gpt-oss-120b"],
    });
    await assert.rejects(
      () => provider.complete([{ role: "user", content: "hi" }]),
      /google\/gemini-2\.5-flash → openai\/gpt-oss-120b/,
    );
  }));
