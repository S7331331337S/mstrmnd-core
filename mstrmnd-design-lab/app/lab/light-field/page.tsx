import type { Metadata } from "next";
import { LightFieldLab } from "@/components/lab/light-field-lab";
import { parseDebug, parseParams, parseUiMode } from "@/lib/lab/light-field-params";
import "./light-field.css";

export const metadata: Metadata = {
  title: "Light field · MSTRMND design lab",
  description: "The same liquid-chrome field as the design lab shader, with live knobs, shareable links, and a paste-ready React component.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LightFieldPage({ searchParams }: { searchParams: SearchParams }) {
  const q = await searchParams;
  return <LightFieldLab initial={parseParams(q)} initialUi={parseUiMode(q)} debug={parseDebug(q)} />;
}
