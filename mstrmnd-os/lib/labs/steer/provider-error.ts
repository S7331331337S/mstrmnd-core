import { APICallError, RetryError } from "ai";

/**
 * Safe, redacted one-line summary of a provider/gateway failure for logs.
 * Never includes the request body, Authorization, cookies, tokens, or raw URLs.
 */
const SECRET_HEADER = /auth|cookie|token|key|secret|authorization|set-cookie/i;
const KEEP_HEADER = /^(retry-after|retry-after-ms|x-ratelimit-.*)$/i;

function safeMessage(message: string): string {
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(api[_-]?key|token|secret)[=:]\s*\S+/gi, "$1=[redacted]")
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .slice(0, 180);
}

function headersOf(err: unknown): Record<string, string> | undefined {
  if (APICallError.isInstance(err)) {
    return err.responseHeaders;
  }
  if (err && typeof err === "object" && "responseHeaders" in err) {
    const h = (err as { responseHeaders?: unknown }).responseHeaders;
    if (h && typeof h === "object") return h as Record<string, string>;
  }
  if (err && typeof err === "object" && "cause" in err) return headersOf((err as { cause: unknown }).cause);
  return undefined;
}

function statusOf(err: unknown): number | undefined {
  if (err && typeof err === "object" && "statusCode" in err) {
    const n = (err as { statusCode: unknown }).statusCode;
    if (typeof n === "number") return n;
  }
  if (err && typeof err === "object" && "cause" in err) return statusOf((err as { cause: unknown }).cause);
  return undefined;
}

export function describeProviderError(err: unknown): string {
  const parts: string[] = [];
  if (RetryError.isInstance(err)) {
    parts.push(`reason=${err.reason}`);
    if (Array.isArray(err.errors) && err.errors.length) parts.push(`attempts=${err.errors.length}`);
  }
  const last = RetryError.isInstance(err) ? err.lastError : err;
  const status = statusOf(last);
  if (status != null) parts.push(`status=${status}`);
  if (last instanceof Error) {
    if (last.name && last.name !== "Error") parts.push(`name=${last.name}`);
    if (last.message) parts.push(`message=${safeMessage(last.message)}`);
  } else if (last != null) {
    parts.push(`message=${safeMessage(String(last))}`);
  }
  const headers = headersOf(last);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      if (SECRET_HEADER.test(key)) continue;
      if (KEEP_HEADER.test(key)) parts.push(`${key}=${String(value).slice(0, 80)}`);
    }
  }
  return parts.join(" ") || "unknown";
}

/** True when the SDK has exhausted provider retries, or the error is a gateway/API call failure. */
export function isProviderRetryError(err: unknown): boolean {
  if (RetryError.isInstance(err) || APICallError.isInstance(err)) return true;
  const name = err instanceof Error ? err.name : "";
  return name === "AI_RetryError" || name === "AI_APICallError" || name.startsWith("AI_Gateway") || name === "GatewayError";
}
