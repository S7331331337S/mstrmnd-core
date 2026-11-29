import { AllianceCommand } from "@/app/_components/alliance-command";
import { activeProviderLabel } from "@/agent/lib/model";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  const provider = activeProviderLabel();
  const session = await getSession();
  const firstName = (session?.name || "operator").split(" ")[0];

  return <AllianceCommand provider={provider} firstName={firstName} />;
}
