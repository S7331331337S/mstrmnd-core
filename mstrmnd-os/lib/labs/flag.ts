import { flag } from "flags/next";
import { decideBriefExtractor } from "./flag-decision";

/**
 * Labs: Brief-to-Proposal Extractor. On in preview/dev, off in production.
 * Listed in the Flags Explorer via lib/flags.ts.
 */
export const briefExtractorFlag = flag<boolean>({
  key: "labs-brief-extractor",
  description: "Labs: Brief-to-Proposal Extractor at /labs/brief-extractor (preview only).",
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  decide() {
    return decideBriefExtractor({
      vercelEnv: process.env.VERCEL_ENV,
      envOverride: process.env.MSTRMND_LABS_BRIEF_EXTRACTOR,
    });
  },
});

/** Plain env check for code paths that cannot use the Flags SDK (the API route runs the same decision). */
export function briefExtractorEnabled(): boolean {
  return decideBriefExtractor({
    vercelEnv: process.env.VERCEL_ENV,
    envOverride: process.env.MSTRMND_LABS_BRIEF_EXTRACTOR,
  });
}
