/**
 * Sign-up allowlist (pre-launch lockdown).
 *
 * While MSTRMND OS is not officially launched, sign-up is internal-only: an
 * email may create an account only if it is on `MSTRMND_SIGNUP_ALLOWLIST`
 * (comma-separated emails, case-insensitive). Everyone else is routed to the
 * early-access request flow instead — no user, workspace, or session is
 * created for them.
 *
 * Env-driven so people can be added without a code change. Fail-closed in
 * production: when the variable is unset or empty, nobody is allowlisted
 * there. Local dev / CI stay open so the auth flows keep working without
 * config.
 */

export const SIGNUP_ALLOWLIST_ENV = "MSTRMND_SIGNUP_ALLOWLIST";

/** Distinct error so the signup route can answer 403 + early-access. */
export class NotAllowlistedError extends Error {
  constructor() {
    super("Sign-up is limited to the MSTRMND team while we're in early access.");
    this.name = "NotAllowlistedError";
  }
}

/** Parse the env var into a set of normalized emails. */
export function parseSignupAllowlist(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * True when `email` may sign up.
 * - Allowlist set: membership required.
 * - Allowlist unset/empty: open outside production, closed in production.
 */
export function isSignupAllowlisted(
  email: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const list = parseSignupAllowlist(env[SIGNUP_ALLOWLIST_ENV]);
  if (list.size > 0) return list.has(email.trim().toLowerCase());
  return env.NODE_ENV !== "production";
}

/** Throw unless `email` may sign up. Checked in `createUser` (lib/users.ts). */
export function assertSignupAllowlisted(
  email: string,
  env: Record<string, string | undefined> = process.env,
): void {
  if (!isSignupAllowlisted(email, env)) throw new NotAllowlistedError();
}
