/**
 * Pure decision for the `os-redesign` flag, kept free of `next/*` imports so
 * it can be unit tested with plain `tsx --test`.
 *
 * - Production: OFF unless `MSTRMND_UI_REDESIGN=1` is set on the project
 *   (a Steele decision). Cookies are ignored, so nobody outside the team can
 *   opt production users in. Team members can still override per-browser
 *   from the Vercel Toolbar (Flags Explorer), which the SDK applies first.
 * - Preview / development: ON by default; `MSTRMND_UI_REDESIGN=0` turns it
 *   off for an environment, and the `mstrmnd-ui` cookie (classic|redesign)
 *   lets a reviewer compare both.
 */
export function decideRedesign(input: {
  vercelEnv: string | undefined;
  envOverride: string | undefined;
  cookie: string | undefined;
}): boolean {
  const { vercelEnv, envOverride, cookie } = input;
  if (vercelEnv === "production") return envOverride === "1";
  if (cookie === "redesign") return true;
  if (cookie === "classic") return false;
  if (envOverride === "0") return false;
  return true;
}
