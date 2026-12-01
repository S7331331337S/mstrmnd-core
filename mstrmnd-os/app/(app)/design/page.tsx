import { notFound } from "next/navigation";
import { activeProviderLabel } from "@/agent/lib/model";
import { redesignFlag } from "@/lib/flags";
import { getCatalog } from "@/lib/models/catalog";
import { DesignFixtures } from "./fixtures";

export const dynamic = "force-dynamic";

/**
 * /design — static fixtures of the command center (tool activity, a workflow
 * run, a pending approval). Auth-gated like the rest of the app; no eve
 * session, no model calls. Lets reviewers see every state without spending.
 */
export default async function DesignPage({ searchParams }: { searchParams: Promise<{ set?: string }> }) {
  if (!(await redesignFlag())) notFound();
  const { set } = await searchParams;
  // The same live Gateway list the real switcher uses, so reviewers see real models and prices.
  const { models, source } = await getCatalog();
  return <DesignFixtures provider={activeProviderLabel()} set={set} catalog={{ source, default: "google/gemini-4-neon", fallbacks: ["google/gemini-2.5-flash", "openai/gpt-oss-120b"], models }} />;
}
