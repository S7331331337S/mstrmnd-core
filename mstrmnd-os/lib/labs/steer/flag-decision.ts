/**
 * Pure decision for the `labs-steer` flag (no `next/*` imports, so it unit
 * tests with plain `tsx --test`).
 *
 * Preview and local development: ON, unless `MSTRMND_LABS_STEER=0`.
 * Production: always OFF. There is deliberately no production override;
 * promoting this out of Labs is a code change, not a toggle.
 */
export function decideSteer(input: { vercelEnv: string | undefined; envOverride: string | undefined }): boolean {
  if (input.vercelEnv === "production") return false;
  return input.envOverride !== "0";
}
