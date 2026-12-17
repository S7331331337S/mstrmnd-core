import { LightFieldLab } from "@/components/lab/light-field-lab";
import { parseDebug, parseParams, parseUiMode } from "@/lib/lab/light-field-params";
import "../lab/light-field/light-field.css";

export const metadata = { title: "Studio · MSTRMND Lab", description: "A dedicated light field canvas with live controls, shareable looks and component export." };
export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  return <LightFieldLab initial={parseParams(q)} initialUi={parseUiMode(q)} debug={parseDebug(q)} />;
}
