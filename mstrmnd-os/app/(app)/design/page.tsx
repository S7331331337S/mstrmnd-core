import { notFound } from "next/navigation";
import { activeProviderLabel } from "@/agent/lib/model";
import { redesignFlag } from "@/lib/flags";
import { DesignFixtures } from "./fixtures";

export const dynamic = "force-dynamic";

/**
 * /design — static fixtures of the command center (tool activity, a workflow
 * run, a pending approval). Auth-gated like the rest of the app; no eve
 * session, no model calls. Lets reviewers see every state without spending.
 */
export default async function DesignPage() {
  if (!(await redesignFlag())) notFound();
  return <DesignFixtures provider={activeProviderLabel()} />;
}
