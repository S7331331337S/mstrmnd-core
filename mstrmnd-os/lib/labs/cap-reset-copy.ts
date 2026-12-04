/** Next cap reset is always midnight UTC. Shown in the viewer's local time. */

export const FALLBACK_CAP_RESET_COPY = "They reset at 4 PM Pacific (midnight UTC)";

/** The next UTC midnight after `now`. */
export function nextUtcMidnight(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
}

/**
 * e.g. "They reset at 4:00 PM your time". Falls back to Pacific if the
 * timezone cannot be resolved (SSR, missing Intl data).
 */
export function formatCapResetCopy(now: Date = new Date(), timeZone?: string): string {
  try {
    const tz = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz) return FALLBACK_CAP_RESET_COPY;
    const formatted = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: tz,
    })
      .format(nextUtcMidnight(now))
      .replace(/\u202f/g, " ");
    return `They reset at ${formatted} your time`;
  } catch {
    return FALLBACK_CAP_RESET_COPY;
  }
}

/** Drop any trailing "resets at midnight UTC" clause so the client can append a local one. */
export function withoutResetClause(message: string): string {
  return message
    .replace(/\s*(They|It) resets? at midnight UTC\.?\s*$/i, "")
    .trim();
}
