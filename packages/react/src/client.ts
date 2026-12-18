// Framework-free client for the @mstrmnd/host HTTP API. No React import here.

export interface MstrmndClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
}

export interface RunSummary {
  runId: string;
  status: string;
  executionMode?: string;
  objectiveVerified?: boolean;
  doctrineRef?: string;
  resultSummary?: string;
  steps: number;
  error?: string;
  boundaryId?: string;
}

export class MstrmndHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "MstrmndHttpError";
  }
}

export function createMstrmndClient(opts: MstrmndClientOptions) {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? globalThis.fetch;

  async function request<T>(
    path: string,
    init: RequestInit & { query?: Record<string, string | number | undefined> } = {}
  ): Promise<T> {
    const { query, ...rest } = init;
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
    const res = await doFetch(url, {
      ...rest,
      headers: {
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...opts.headers,
        ...(rest.headers as Record<string, string> | undefined),
      },
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      const msg =
        data && typeof data === "object" && "error" in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status}`;
      throw new MstrmndHttpError(res.status, msg);
    }
    return data as T;
  }

  return {
    health: () => request<unknown>("/health"),
    listAgents: () => request<unknown>("/v1/agents"),
    getContext: () => request<unknown>("/v1/context"),
    searchMemory: (q: string, limit = 10) =>
      request<unknown>("/v1/memory", { query: { q, limit } }),
    listWorkspace: (mount?: string, path?: string) =>
      request<unknown>("/v1/workspace", { query: { mount, path } }),
    readFile: (path: string, mount?: string) =>
      request<unknown>("/v1/workspace/file", { query: { path, mount } }),
    stageDraft: (path: string, content: string, mountId?: string) =>
      request<unknown>("/v1/workspace/drafts", {
        method: "POST",
        body: JSON.stringify({ path, content, mountId }),
      }),
    // The host rejects approval without the operator token; never ship it to untrusted clients.
    approveDraft: (draftId: string, approveToken: string) =>
      request<unknown>(
        `/v1/workspace/drafts/${encodeURIComponent(draftId)}/approve`,
        { method: "POST", headers: { "x-mstrmnd-approve": approveToken } }
      ),
    run: (goal: string, agentId?: string, dryRun = true) =>
      request<RunSummary>("/v1/runs", {
        method: "POST",
        body: JSON.stringify({ goal, agentId, dryRun }),
      }),
  };
}

export type MstrmndClient = ReturnType<typeof createMstrmndClient>;
