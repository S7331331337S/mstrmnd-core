import { flag } from "flags/next";
import { decideRedesign } from "./ui-flag-decision";

/**
 * Feature flags (Flags SDK, flags-as-code). Listed in the Vercel Toolbar's
 * Flags Explorer through app/.well-known/vercel/flags. No provider/secret is
 * needed: overrides set from the Toolbar are platform-signed on Vercel.
 */
export const redesignFlag = flag<boolean>({
  key: "os-redesign",
  description:
    "Reimagined Mastermind OS UI: command center, sessions sidebar, ⌘K, live activity, approval cards, light mode.",
  defaultValue: false,
  options: [
    { value: false, label: "Classic" },
    { value: true, label: "Redesign" },
  ],
  decide({ cookies }) {
    return decideRedesign({
      vercelEnv: process.env.VERCEL_ENV,
      envOverride: process.env.MSTRMND_UI_REDESIGN,
      cookie: cookies.get("mstrmnd-ui")?.value,
    });
  },
});

// Labs: Brief-to-Proposal Extractor (preview only). Re-exported so the Flags Explorer lists it.
export { briefExtractorFlag } from "./labs/flag";

// Labs: Steerable Agent Run (preview only). Re-exported so the Flags Explorer lists it.
export { steerFlag } from "./labs/steer/flag";
