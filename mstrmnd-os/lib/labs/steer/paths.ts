/**
 * Paths the session proxy lets through without a sign-in, for the Labs
 * Steerable Agent Run only. Preview and dev only: in production this returns
 * false, so the paths stay behind the normal sign-in redirect (and the flag
 * is off there as well, so they 404 even for signed-in users).
 */
export const STEER_PUBLIC_PATHS = ["/labs/steer", "/api/labs/steer"] as const;

export function isSteerPublicPath(pathname: string, vercelEnv: string | undefined): boolean {
  if (vercelEnv === "production") return false;
  return STEER_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
