/**
 * Path rules for proxy.ts, kept free of `next/*` imports so they can be unit
 * tested with plain `tsx --test`.
 */

/**
 * Vercel Workflow / eve internal routes. The runtime POSTs to
 * `/.well-known/workflow/v1/flow` (and `/step`, `/webhook/*`) with its own
 * auth; a proxy that redirects or touches these requests breaks workflow
 * execution ("Cannot perform ArrayBuffer.prototype.slice on a detached
 * ArrayBuffer"). Must never be gated or rewritten by the session proxy.
 * https://useworkflow.dev/docs/getting-started/next (Configure Proxy Handler)
 */
export const WORKFLOW_PREFIX = "/.well-known/workflow";

export function isWorkflowPath(pathname: string): boolean {
  return pathname === WORKFLOW_PREFIX || pathname.startsWith(`${WORKFLOW_PREFIX}/`);
}

/**
 * Paths the session proxy never gates. `/eve` enforces its own auth against
 * the session cookie; `/.well-known/vercel` (Flags Explorer discovery)
 * verifies the Vercel Toolbar's signed token itself; the BotID prefix must
 * load on the signed-out sign-in page.
 */
export const PUBLIC_PREFIXES = [
  "/sign-in",
  "/sign-up",
  // Early-access request page + intake endpoint (pre-launch). The page and
  // POST are public by design; GET /api/early-access requires a session in
  // its handler.
  "/early-access",
  "/api/auth",
  "/api/early-access",
  "/api/board",
  // Grok Bot routine callbacks: authenticated by a per-job reply token.
  "/api/plugins/callback",
  // Long-run Workflow PoC: 404 in production; preview sits behind Vercel Authentication.
  "/api/poc",
  "/eve",
  "/field",
  "/lab",
  "/.well-known/vercel",
  // Social preview image must be fetchable by unfurlers (Slack, X, iMessage).
  "/opengraph-image",
  // Vercel BotID client script + proxy (rewritten to api.vercel.com by withBotId).
  "/149e9513-01fa-4fb0-aad4-566afd725d1b",
];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
