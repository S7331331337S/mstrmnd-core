/**
 * Pure decision for the `labs-brief-extractor` flag (no `next/*` imports, so it
 * unit tests with plain `tsx --test`).
 *
 * Preview and local development: ON, unless `MSTRMND_LABS_BRIEF_EXTRACTOR=0`.
 * Production: always OFF. There is deliberately no env override for production;
 * promoting this out of Labs is a code change, not a toggle.
 */
export function decideBriefExtractor(input: {
  vercelEnv: string | undefined;
  envOverride: string | undefined;
}): boolean {
  if (input.vercelEnv === "production") return false;
  return input.envOverride !== "0";
}
