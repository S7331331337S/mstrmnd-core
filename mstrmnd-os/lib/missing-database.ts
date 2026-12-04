/**
 * Shared detection for the fail-closed Vercel-without-Postgres errors thrown
 * by userStore (#46) and thirdMind(). Callers map these to HTTP 503.
 */
export function isMissingDatabaseError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /DATABASE_URL/i.test(message);
}

export function missingDatabaseStatus(error: unknown, fallback = 500): number {
  return isMissingDatabaseError(error) ? 503 : fallback;
}
