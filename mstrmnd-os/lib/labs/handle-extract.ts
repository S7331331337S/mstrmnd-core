import {
  ACCEPTED_MIME,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  MIN_TEXT_CHARS,
  isEmptyProposal,
  type ExtractResponse,
} from "./brief-schema";
import type { createDailyCap } from "./daily-cap";
import { normalizeAnswers, type ExtractState, type Extractor } from "./extract";

/**
 * Request handling for POST/GET /api/labs/extract, with its dependencies
 * injected so the cap, validation and error paths are testable without a
 * network. PRIVACY: nothing here logs the brief, the file name or the model
 * answers. The only thing ever logged is an error class name.
 */

export type Deps = {
  enabled: () => boolean;
  cap: ReturnType<typeof createDailyCap>;
  extractor: Extractor;
  modelId: () => string;
  logError?: (kind: string) => void;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

const err = (status: number, code: string, message: string, headers?: Record<string, string>) =>
  json({ error: code, message }, status, headers);

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser callers have none; caps still apply
  try {
    return new URL(origin).host === (req.headers.get("host") ?? new URL(req.url).host);
  } catch {
    return false;
  }
}

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);
function sniff(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  return null;
}

const NO_FLAG = () => new Response("Not found", { status: 404 });

export async function handleGet(req: Request, deps: Deps): Promise<Response> {
  if (!deps.enabled()) return NO_FLAG();
  const remaining = await deps.cap.peek(clientIp(req));
  return json({ ...remaining, model: deps.modelId() });
}

export async function handlePost(req: Request, deps: Deps): Promise<Response> {
  if (!deps.enabled()) return NO_FLAG();
  if (!sameOrigin(req)) return err(403, "forbidden", "Requests must come from this page.");

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_FILE_BYTES + 64 * 1024) {
    return err(413, "too_large", "That file is over 5 MB. Try a smaller file or paste the text.");
  }

  // 1. Parse and validate. Rejected input never counts against the cap.
  let state: ExtractState;
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  try {
    if (type.startsWith("application/json")) {
      const body = (await req.json()) as { text?: unknown };
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length < MIN_TEXT_CHARS) {
        return err(400, "too_short", "Paste a bit more of the brief (at least a couple of sentences).");
      }
      if (text.length > MAX_TEXT_CHARS) {
        return err(413, "too_long", `That text is over ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters. Paste the key section instead.`);
      }
      state = text;
    } else if (type.startsWith("multipart/form-data")) {
      const file = (await req.formData()).get("file");
      if (!(file instanceof File) || file.size === 0) {
        return err(400, "no_file", "Choose a file to upload.");
      }
      if (file.size > MAX_FILE_BYTES) {
        return err(413, "too_large", "That file is over 5 MB. Try a smaller file or paste the text.");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const declaredType = file.type.toLowerCase();
      if (!(ACCEPTED_MIME as readonly string[]).includes(declaredType)) {
        return err(415, "unsupported_type", "That file type isn't supported. Use a PDF, PNG, JPG or plain-text file.");
      }
      if (declaredType === "text/plain") {
        const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
        if (text.length < MIN_TEXT_CHARS) return err(400, "too_short", "That file has very little text in it.");
        if (text.length > MAX_TEXT_CHARS) {
          return err(413, "too_long", `That text is over ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters. Use the key section instead.`);
        }
        state = text;
      } else {
        const real = sniff(bytes);
        if (real !== declaredType) {
          return err(415, "unsupported_type", "That file doesn't look like the type it claims to be.");
        }
        state = [{ type: "file", data: bytes, mediaType: declaredType }];
      }
    } else {
      return err(415, "unsupported_type", "Send a file upload or JSON with a text field.");
    }
  } catch {
    return err(400, "bad_request", "We couldn't read that request.");
  }

  // 2. Daily cap, before any model spend.
  const cap = await deps.cap.consume(clientIp(req));
  if (!cap.ok) {
    return err(
      429,
      "demo_limit",
      cap.scope === "global"
        ? "The demo has hit today's limit. It resets at midnight UTC."
        : "You've used today's demo runs. They reset at midnight UTC.",
      { "Retry-After": String(cap.retryAfterSeconds) },
    );
  }

  // 3. Extract.
  try {
    const { raw, ...usage } = await deps.extractor(state);
    const { proposal, confidence } = normalizeAnswers(raw);
    if (isEmptyProposal(proposal)) {
      return err(422, "nothing_found", "We couldn't find a brief in that. Try a different file, or paste the text.");
    }
    const body: ExtractResponse = {
      proposal,
      confidence,
      usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens },
      model: deps.modelId(),
      demo: { remainingToday: cap.remainingToday, dailyLimit: cap.dailyLimit },
    };
    return json(body);
  } catch (e) {
    // Class name only: error messages can echo request content.
    deps.logError?.(e instanceof Error ? e.name : "UnknownError");
    return err(502, "extract_failed", "The extraction service didn't answer. Try again in a moment.");
  }
}
