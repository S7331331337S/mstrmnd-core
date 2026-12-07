import { flag } from "flags/next";
import { decideSteer } from "./flag-decision";

const decide = () =>
  decideSteer({ vercelEnv: process.env.VERCEL_ENV, envOverride: process.env.MSTRMND_LABS_STEER });

/**
 * Labs: Steerable Agent Run. On in preview/dev, off in production (the page
 * and its API return 404). Listed in the Flags Explorer via lib/flags.ts.
 */
export const steerFlag = flag<boolean>({
  key: "labs-steer",
  description: "Labs: Steerable Agent Run at /labs/steer (preview only).",
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  decide,
});

/** Same decision for the API route, which does not go through the Flags SDK. */
export function steerEnabled(): boolean {
  return decide();
}
