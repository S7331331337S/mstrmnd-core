/**
 * Shared detection for the fail-closed Vercel-without-Postgres errors thrown
 * by userStore (#46) and thirdMind(). Callers map these to HTTP 503.
 */
export const GENERIC_THIRD_MIND_UNAVAILABLE = "Third-Mind is unavailable.";

export function isMissingDatabaseError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /DATABASE_URL/i.test(message);
}

export function missingDatabaseStatus(error: unknown, fallback = 500): number {
  return isMissingDatabaseError(error) ? 503 : fallback;
}

/**
 * Public Third-Mind error payload. Only the missing-DB guard message is
 * echoed to the client (HTTP 503). Every other failure is logged server-side
 * and returned as a generic 500, so Postgres/RLS internals do not leak.
 */
export function thirdMindClientError(error: unknown): { error: string; status: number } {
  if (isMissingDatabaseError(error)) {
    const message = error instanceof Error ? error.message : GENERIC_THIRD_MIND_UNAVAILABLE;
    return { error: message, status: 503 };
  }
  console.error("[third-mind]", error);
  return { error: GENERIC_THIRD_MIND_UNAVAILABLE, status: 500 };
}
