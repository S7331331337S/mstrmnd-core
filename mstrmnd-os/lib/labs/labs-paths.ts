/**
 * Paths the session proxy lets through without a sign-in, for the Labs Brief
 * Extractor only. Used by proxy.ts. Preview and dev only: in production this
 * returns false, so the paths stay behind the normal sign-in redirect (and the
 * flag is off there as well).
 */
const LABS_PUBLIC = ["/labs/brief-extractor", "/api/labs/extract", "/samples/labs-brief-"];

export function isLabsPublicPath(pathname: string, vercelEnv: string | undefined): boolean {
  if (vercelEnv === "production") return false;
  return LABS_PUBLIC.some((p) => pathname === p || pathname.startsWith(p.endsWith("-") ? p : `${p}/`));
}
