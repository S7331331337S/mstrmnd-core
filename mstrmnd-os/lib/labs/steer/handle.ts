import type { LanguageModel } from "ai";
import type { DailyCap } from "./daily-cap";
import { LIMITS, MESSAGE_ID, RUN_ID, type MessageKind } from "./protocol";
import { localRuns, type Relay } from "./relay";
import { startReviseFollowUp, startRun } from "./run";

/**
 * Request handling for /api/labs/steer, with dependencies injected so the
 * flag, cap, validation and no-log rules are testable without a network.
 *
 * POST { action: "start", runId, brief }       -> NDJSON stream of SteerEvent
 * POST { action: "message", runId, id, seq, kind, text } -> 202 / 4xx JSON
 * POST { action: "revise", runId, brief?, steer?, sections? } -> 202 or NDJSON
 * GET                                          -> { remainingToday, dailyLimit, model }
 *
 * PRIVACY: never logs the brief, a steer, or model output. Logs are an
 * error class name, the served model id, and a redacted provider line
 * (status, retry-after, x-ratelimit-*).
 */

export type Deps = {
  enabled: () => boolean;
  cap: DailyCap;
  model: () => LanguageModel;
  modelId: () => string;
  relay?: Relay;
  paceMs?: number;
  relayPollMs?: number;
  providerOptions?: Record<string, Record<string, unknown>>;
  logError?: (kind: string) => void;
  logServed?: (model: string) => void;
  logProvider?: (detail: string) => void;
  /**
   * Preview-only test hooks (`x-labs-steer-force-relay` / `x-labs-steer-force-missed` /
   * `x-labs-steer-force-provider-error`).
   * Always false when VERCEL_ENV is production, even if this returns true.
   */
  allowTestHooks?: () => boolean;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const err = (status: number, code: string, message: string, headers?: Record<string, string>) =>
  json({ error: code, message }, status, headers);

const NOT_FOUND = () => new Response("Not found", { status: 404 });

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser callers have none; the cap still applies
  try {
    return new URL(origin).host === (req.headers.get("host") ?? new URL(req.url).host);
  } catch {
    return false;
  }
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

function hooksOn(deps: Deps): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  return deps.allowTestHooks?.() === true;
}

function hook(req: Request, deps: Deps, name: "relay" | "missed" | "provider-error"): boolean {
  return hooksOn(deps) && req.headers.get(`x-labs-steer-force-${name}`) === "1";
}

export async function handleGet(req: Request, deps: Deps): Promise<Response> {
  if (!deps.enabled()) return NOT_FOUND();
  return json({ ...deps.cap.peek(clientIp(req)), model: deps.modelId() });
}

export async function handlePost(req: Request, deps: Deps): Promise<Response> {
  if (!deps.enabled()) return NOT_FOUND();
  if (!sameOrigin(req)) return err(403, "forbidden", "Requests must come from this page.");
  if (Number(req.headers.get("content-length") ?? 0) > 16 * 1024) {
    return err(413, "too_large", "That message is too long.");
  }

  let body: Record<string, unknown>;
  try {
    const parsed = (await req.json()) as unknown;
    if (typeof parsed !== "object" || parsed === null) throw new Error("bad");
    body = parsed as Record<string, unknown>;
  } catch {
    return err(400, "bad_request", "We couldn't read that request.");
  }

  const runId = typeof body.runId === "string" ? body.runId : "";
  if (!RUN_ID.test(runId)) return err(400, "bad_request", "Missing run id.");

  if (body.action === "start") return start(req, deps, runId, clean(body.brief));
  if (body.action === "message") return message(req, deps, runId, body);
  if (body.action === "revise") return revise(req, deps, runId, body);
  return err(400, "bad_request", "Unknown action.");
}

async function start(req: Request, deps: Deps, runId: string, brief: string): Promise<Response> {
  // 1. Validate. Rejected input never counts against the cap.
  if (brief.length < LIMITS.briefMin) return err(400, "too_short", "Describe the job in a sentence or two.");
  if (brief.length > LIMITS.briefMax) {
    return err(413, "too_long", `Keep the brief under ${LIMITS.briefMax} characters.`);
  }
  if (localRuns.has(runId)) return err(409, "run_exists", "That run is already going.");

  // 2. Daily cap, before any model call.
  const cap = deps.cap.consume(clientIp(req));
  if (!cap.ok) {
    return err(
      429,
      "demo_limit",
      cap.scope === "global"
        ? "The demo has used today's runs. It resets at midnight UTC."
        : "You've used today's demo runs. They reset at midnight UTC.",
      { "Retry-After": String(cap.retryAfterSeconds) },
    );
  }

  // 3. Stream the run.
  let model: LanguageModel;
  try {
    model = deps.model();
  } catch (e) {
    deps.logError?.(e instanceof Error ? e.name : "UnknownError");
    return err(502, "model_unavailable", "The agent isn't available right now. Try again in a moment.");
  }
  const stream = startRun({
    runId,
    brief,
    model,
    modelId: deps.modelId(),
    remainingToday: cap.remainingToday,
    paceMs: deps.paceMs,
    relayPollMs: deps.relayPollMs,
    relay: deps.relay,
    abortSignal: req.signal,
    providerOptions: deps.providerOptions,
    logError: deps.logError,
    logServed: deps.logServed,
    logProvider: deps.logProvider,
    forceProviderError: hook(req, deps, "provider-error"),
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

async function message(req: Request, deps: Deps, runId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === "string" ? body.id : "";
  const seq = typeof body.seq === "number" && Number.isInteger(body.seq) ? body.seq : 0;
  const kind = body.kind === "steer" || body.kind === "queue" ? (body.kind as MessageKind) : null;
  const text = clean(body.text);
  if (!MESSAGE_ID.test(id) || seq < 1 || seq > 50 || !kind) return err(400, "bad_request", "That message is malformed.");
  if (text.length < LIMITS.messageMin) return err(400, "too_short", "Type a few words first.");
  if (text.length > LIMITS.messageMax) {
    return err(413, "too_long", `Keep it under ${LIMITS.messageMax} characters.`);
  }

  const payload = { id, seq, kind, text };
  const local = localRuns.get(runId);

  if (local && hook(req, deps, "missed")) {
    const r = local.miss(payload, "expired");
    if (r === "ok" || r === "duplicate") return json({ accepted: true, via: "direct", missed: true }, 202);
    if (r === "limit") {
      return err(429, "message_limit", kind === "steer" ? "This run has taken all its steers." : "This run's queue is full.");
    }
    return err(409, "run_ended", "That run has finished. Start a new one.");
  }

  // Preview-only: skip same-instance delivery and go through the relay, so we
  // can prove the cross-instance path on a single preview instance.
  if (hook(req, deps, "relay")) {
    if (!deps.relay) return err(503, "relay_unavailable", "Couldn't reach the run. Try again.");
    try {
      if (local || (await deps.relay.isAlive(runId))) {
        await deps.relay.put(runId, seq, { id, kind, text });
        return json({ accepted: true, via: "relay" }, 202);
      }
    } catch (e) {
      deps.logError?.(e instanceof Error ? e.name : "UnknownError");
      return err(503, "relay_unavailable", "Couldn't reach the run. Try again.");
    }
    return err(409, "run_ended", "That run has finished. Start a new one.");
  }

  if (local) {
    const r = local.deliver(payload);
    if (r === "ok" || r === "duplicate") return json({ accepted: true, via: "direct" }, 202);
    if (r === "limit") {
      return err(429, "message_limit", kind === "steer" ? "This run has taken all its steers." : "This run's queue is full.");
    }
    return err(409, "run_ended", "That run has finished. Start a new one.");
  }

  if (deps.relay) {
    try {
      if (await deps.relay.isAlive(runId)) {
        await deps.relay.put(runId, seq, { id, kind, text });
        return json({ accepted: true, via: "relay" }, 202);
      }
    } catch (e) {
      deps.logError?.(e instanceof Error ? e.name : "UnknownError");
      return err(503, "relay_unavailable", "Couldn't reach the run. Try again.");
    }
  }
  return err(409, "run_ended", "That run has finished. Start a new one.");
}

async function revise(req: Request, deps: Deps, runId: string, body: Record<string, unknown>): Promise<Response> {
  const local = localRuns.get(runId);
  if (local) {
    const r = local.requestRevise();
    if (r === "ok") return json({ accepted: true, via: "run" }, 202);
    if (r === "busy") return err(409, "revise_busy", "Already updating earlier sections.");
    if (r === "none") return err(409, "nothing_to_revise", "Nothing earlier to update.");
    // "ended": the run finished between the click and this request; fall through.
  }

  const brief = clean(body.brief);
  const steer = clean(body.steer);
  const raw = body.sections;
  if (!Array.isArray(raw) || raw.length === 0 || !brief || !steer) {
    return err(409, "run_ended", "That run has finished. Start a new one to keep going.");
  }
  const sections: Array<{ index: number; title: string; points: string[] }> = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as { index?: unknown; title?: unknown; points?: unknown };
    if (typeof row.index !== "number" || !Number.isInteger(row.index) || row.index < 0 || row.index >= LIMITS.maxSections) {
      return err(400, "bad_request", "That update was malformed.");
    }
    sections.push({
      index: row.index,
      title: typeof row.title === "string" ? row.title.slice(0, 80) : "",
      points: Array.isArray(row.points) ? row.points.filter((p): p is string => typeof p === "string").slice(0, 5) : [],
    });
  }
  if (sections.length === 0) return err(400, "bad_request", "That update was malformed.");

  const cap = deps.cap.consume(clientIp(req));
  if (!cap.ok) {
    return err(
      429,
      "demo_limit",
      cap.scope === "global"
        ? "The demo has used today's runs. It resets at midnight UTC."
        : "You've used today's demo runs. They reset at midnight UTC.",
      { "Retry-After": String(cap.retryAfterSeconds) },
    );
  }

  let model: LanguageModel;
  try {
    model = deps.model();
  } catch (e) {
    deps.logError?.(e instanceof Error ? e.name : "UnknownError");
    return err(502, "model_unavailable", "The agent isn't available right now. Try again in a moment.");
  }

  const stream = startReviseFollowUp({
    runId,
    brief,
    steer,
    sections,
    model,
    modelId: deps.modelId(),
    remainingToday: cap.remainingToday,
    paceMs: deps.paceMs,
    abortSignal: req.signal,
    providerOptions: deps.providerOptions,
    logError: deps.logError,
    logServed: deps.logServed,
    logProvider: deps.logProvider,
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
