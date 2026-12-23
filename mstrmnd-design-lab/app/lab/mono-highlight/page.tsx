import type { Metadata } from "next";
import { MonoHighlightClient } from "./mono-highlight-client";

export const metadata: Metadata = {
  title: "Zero-JS Agent Trace & Code Panel · MSTRMND Design Lab",
  description:
    "Editable native textarea syntax-highlighted inside GeistMonoHighlight.woff2 with CSS @font-palette-values and a fail-closed OpenType limit guard.",
};

export default function MonoHighlightPage() {
  return <MonoHighlightClient />;
}
