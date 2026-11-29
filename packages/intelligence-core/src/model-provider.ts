import { createGateway, generateText } from "ai";

export interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelCompleteOptions {
  temperature?: number;
  maxTokens?: number;
}

export interface ModelProvider {
  readonly id: string;
  /** Declared provider access; missing metadata fails closed in the orchestrator. */
  readonly policy?: { networkDestinations: string[]; credentialIds: string[]; estimatedCostUsd: number };
  complete(
    messages: ModelMessage[],
    opts?: ModelCompleteOptions
  ): Promise<string>;
}

/** Offline/CI provider — echoes the last user message with a fixed prefix. */
export class EchoProvider implements ModelProvider {
  readonly id = "echo";
  readonly policy = { networkDestinations: [], credentialIds: [], estimatedCostUsd: 0 };

  async complete(messages: ModelMessage[]): Promise<string> {
    const last = [...messages].reverse().find((m) => m.role === "user");
    const text = last?.content ?? "";
    return `[echo] ${text.slice(0, 2000)}`;
  }
}

export interface OpenAICompatibleConfig {
  apiKey: string;
  /** Conservative per-call budget reservation; required for governed remote calls. */
  estimatedCostUsd?: number;
  credentialId?: string;
  /** OpenAI-compatible chat completions base, e.g. https://api.openai.com/v1 */
  baseUrl?: string;
  /** Model id (provider-specific) */
  model?: string;
  /** Optional org header */
  organization?: string;
}

/**
 * Model-agnostic HTTP provider using the OpenAI Chat Completions wire format.
 * Works with OpenAI, compatible proxies, and many local gateways.
 */
export class OpenAICompatibleProvider implements ModelProvider {
  readonly id = "openai-compatible";
  readonly policy: { networkDestinations: string[]; credentialIds: string[]; estimatedCostUsd: number };
  private apiKey: string;
  private baseUrl: string;
  private model: string;
  private organization?: string;

  constructor(config: OpenAICompatibleConfig) {
    if (!config.apiKey?.trim()) {
      throw new Error("OpenAICompatibleProvider requires an API key");
    }
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl ?? "https://api.openai.com/v1").replace(
      /\/$/,
      ""
    );
    this.policy = {
      networkDestinations: [this.baseUrl],
      credentialIds: [config.credentialId ?? "model-api-key"],
      estimatedCostUsd: config.estimatedCostUsd ?? Infinity,
    };
    this.model = config.model ?? "gpt-4o-mini";
    this.organization = config.organization;
  }

  async complete(
    messages: ModelMessage[],
    opts: ModelCompleteOptions = {}
  ): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (this.organization) {
      headers["OpenAI-Organization"] = this.organization;
    }

    const body = {
      model: this.model,
      messages,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 2048,
    };

    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers,
      body: JSON.stringify(body),
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `model provider HTTP ${res.status} from ${url}: ${text.slice(0, 800)}`
      );
    }

    let data: {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    try {
      data = JSON.parse(text) as typeof data;
    } catch {
      throw new Error(`model provider returned non-JSON: ${text.slice(0, 200)}`);
    }

    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("model provider returned empty content");
    }
    return content;
  }
}

/** Vercel AI Gateway host used for policy / boundary allow-listing. */
export const GATEWAY_HOST = "ai-gateway.vercel.sh";
export const GATEWAY_NETWORK_DESTINATION = `https://${GATEWAY_HOST}`;

/**
 * Defaults match the mstrmnd-os production Gateway chain (MSTRMND_MODEL /
 * MSTRMND_MODEL_FALLBACKS on the mstrmnd-core project). model.ts's own
 * code fallback when those env vars are unset is `xai/grok-4` with no
 * fallback list — see the PR for that deviation.
 */
export const DEFAULT_GATEWAY_MODEL = "google/gemini-2.5-flash";
export const DEFAULT_GATEWAY_FALLBACK = "openai/gpt-oss-120b";

/**
 * Conservative per-call reservation so two complete() calls (plan +
 * synthesis) stay under the Operator Zero $1 ceiling. Override with
 * MSTRMND_MODEL_CALL_BUDGET_USD.
 */
export const DEFAULT_GATEWAY_CALL_BUDGET_USD = 0.05;

export const MODEL_PROVIDER_IDS = "echo | openai | openai-compatible | gateway";

export interface GatewayProviderConfig {
  model?: string;
  fallbacks?: string[];
  estimatedCostUsd?: number;
}

/**
 * Same helper as mstrmnd-os/agent/lib/model.ts: a configured key is passed
 * through to createGateway; when absent, the SDK authenticates with the
 * Vercel OIDC token the platform injects per request.
 */
function gatewayKey(): string | undefined {
  return process.env.AI_GATEWAY_API_KEY ?? process.env.AI_GATEWAY;
}

/** Primary Gateway model id: MSTRMND_MODEL, else the OS prod default. */
export function gatewayModelId(env: NodeJS.ProcessEnv = process.env): string {
  return envTrim(env, "MSTRMND_MODEL") ?? DEFAULT_GATEWAY_MODEL;
}

/**
 * Fallback chain: MSTRMND_MODEL_FALLBACKS is a comma-separated list of
 * Gateway model ids, same env name as model.ts. Unset means the OS prod
 * default (`openai/gpt-oss-120b`); an explicit empty value means no fallback.
 */
export function gatewayFallbacks(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.MSTRMND_MODEL_FALLBACKS;
  const source = raw === undefined ? DEFAULT_GATEWAY_FALLBACK : raw;
  return source
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Keyless Vercel AI Gateway provider. Auth is OIDC on Vercel (no API key
 * required). complete() tries the primary model, then each fallback in
 * order, and fails only when every model fails. This is application-level
 * sequential fallback so ModelProvider.complete() can observe the second
 * model after a primary error; model.ts instead sends the chain in one
 * request via providerOptions.gateway.models.
 */
export class GatewayProvider implements ModelProvider {
  readonly id = "gateway";
  readonly policy: { networkDestinations: string[]; credentialIds: string[]; estimatedCostUsd: number };
  readonly model: string;
  readonly fallbacks: string[];

  constructor(config: GatewayProviderConfig = {}) {
    this.model = config.model?.trim() || gatewayModelId();
    this.fallbacks = (config.fallbacks ?? gatewayFallbacks()).filter(
      (id) => id !== this.model
    );
    this.policy = {
      networkDestinations: [GATEWAY_NETWORK_DESTINATION],
      // Keyless OIDC declares no credential. If a key is already in the
      // environment, declare it so the boundary can require an explicit allow.
      credentialIds: gatewayKey() ? ["ai-gateway-api-key"] : [],
      estimatedCostUsd:
        config.estimatedCostUsd ??
        (env("MSTRMND_MODEL_CALL_BUDGET_USD")
          ? Number(env("MSTRMND_MODEL_CALL_BUDGET_USD"))
          : DEFAULT_GATEWAY_CALL_BUDGET_USD),
    };
  }

  async complete(
    messages: ModelMessage[],
    opts: ModelCompleteOptions = {}
  ): Promise<string> {
    const models = [this.model, ...this.fallbacks];
    const errors: string[] = [];
    for (const id of models) {
      try {
        return await this.completeOnce(id, messages, opts);
      } catch (err) {
        errors.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    throw new Error(
      `gateway provider failed for ${models.join(" → ")}: ${errors.join("; ")}`
    );
  }

  private async completeOnce(
    modelId: string,
    messages: ModelMessage[],
    opts: ModelCompleteOptions
  ): Promise<string> {
    // AI SDK / Gateway rejects role: "system" in `messages`. Fold those
    // into `instructions` so the existing ModelMessage contract still works.
    const instructions = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const conversation = messages.filter((m) => m.role !== "system");
    const result = await generateText({
      model: createGateway({ apiKey: gatewayKey() })(modelId),
      ...(instructions ? { instructions } : {}),
      messages: conversation,
      temperature: opts.temperature ?? 0.2,
      maxOutputTokens: opts.maxTokens ?? 2048,
      // Application-level fallback below tries the next model immediately.
      // SDK retries would delay failover and fight the fallback tests.
      maxRetries: 0,
    });
    if (typeof result.text !== "string" || !result.text.trim()) {
      throw new Error("model provider returned empty content");
    }
    return result.text;
  }
}

function env(name: string): string | undefined {
  return envTrim(process.env, name);
}

function envTrim(envObj: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = envObj[name];
  return v && v.trim() ? v.trim() : undefined;
}

/**
 * Echo is an offline simulation. It may run only under `NODE_ENV=test` or when
 * the operator opts in explicitly with `MSTRMND_ALLOW_ECHO=1`. Every other
 * environment (including `NODE_ENV` unset and `VERCEL_ENV=preview|production`)
 * fails closed.
 */
export function isEchoAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "test" || env.MSTRMND_ALLOW_ECHO === "1";
}

export function assertEchoAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (!isEchoAllowed(env)) {
    throw new Error(
      "EchoProvider is an offline simulation: allowed only when NODE_ENV=test or MSTRMND_ALLOW_ECHO=1"
    );
  }
}

/**
 * Resolve provider from name / env. There is no default provider: an unset
 * `MSTRMND_MODEL_PROVIDER` throws.
 *
 * - `echo`: offline simulation; see {@link isEchoAllowed}
 * - `openai` | `openai-compatible`: Chat Completions HTTP API (API key required)
 * - `gateway`: Vercel AI Gateway via OIDC (no API key required)
 *
 * Env:
 * - MSTRMND_MODEL_PROVIDER (required; no default, including on Vercel)
 * - MSTRMND_ALLOW_ECHO=1 (opt-in for echo outside NODE_ENV=test)
 * - MSTRMND_MODEL_API_KEY or OPENAI_API_KEY (openai / openai-compatible)
 * - MSTRMND_MODEL_BASE_URL (default https://api.openai.com/v1)
 * - MSTRMND_MODEL_NAME (openai / openai-compatible model id, default gpt-4o-mini)
 * - MSTRMND_MODEL (gateway primary model id, default google/gemini-2.5-flash)
 * - MSTRMND_MODEL_FALLBACKS (gateway fallback list, default openai/gpt-oss-120b)
 * - MSTRMND_MODEL_ORG (optional)
 * - MSTRMND_MODEL_CALL_BUDGET_USD (optional per-call reservation)
 */
export function resolveModelProvider(
  name: string | undefined = process.env.MSTRMND_MODEL_PROVIDER
): ModelProvider {
  const id = (name ?? "").trim().toLowerCase();
  if (!id) {
    throw new Error(
      `MSTRMND_MODEL_PROVIDER must be configured explicitly (${MODEL_PROVIDER_IDS}); there is no default`
    );
  }
  if (id === "echo") {
    assertEchoAllowed();
    return new EchoProvider();
  }

  if (id === "gateway") {
    return new GatewayProvider();
  }

  if (id === "openai" || id === "openai-compatible") {
    const apiKey =
      env("MSTRMND_MODEL_API_KEY") ?? env("OPENAI_API_KEY");
    if (!apiKey) {
      throw new Error(
        `MSTRMND_MODEL_PROVIDER=${id} requires MSTRMND_MODEL_API_KEY or OPENAI_API_KEY`
      );
    }
    return new OpenAICompatibleProvider({
      apiKey,
      baseUrl: env("MSTRMND_MODEL_BASE_URL"),
      model: env("MSTRMND_MODEL_NAME"),
      organization: env("MSTRMND_MODEL_ORG"),
      estimatedCostUsd: env("MSTRMND_MODEL_CALL_BUDGET_USD") ? Number(env("MSTRMND_MODEL_CALL_BUDGET_USD")) : undefined,
    });
  }

  throw new Error(
    `Unknown MSTRMND_MODEL_PROVIDER=${name}. Use ${MODEL_PROVIDER_IDS}`
  );
}
