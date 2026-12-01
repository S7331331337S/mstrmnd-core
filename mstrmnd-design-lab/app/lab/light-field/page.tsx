import type { Metadata } from "next";
import { LightFieldLab } from "@/components/lab/light-field-lab";
import { parseParams } from "@/lib/lab/light-field-params";
import "./light-field.css";

export const metadata: Metadata = {
  title: "Light field · MSTRMND design lab",
  description: "A thin-film shader with live controls, shareable links, and a paste-ready React component.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LightFieldPage({ searchParams }: { searchParams: SearchParams }) {
  const initial = parseParams(await searchParams);
  return <LightFieldLab initial={initial} />;
}
