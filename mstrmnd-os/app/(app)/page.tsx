import { AllianceCommand } from "@/app/_components/alliance-command";
import { ClassicHome } from "@/app/_components/classic/home";
import { activeProviderLabel, gatewayFallbacks } from "@/agent/lib/model";
import { modelChain } from "@/lib/models/select";
import { storageBackend } from "@/lib/attachment-store";
import { getSession } from "@/lib/auth";
import { redesignFlag } from "@/lib/flags";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await redesignFlag())) return <ClassicHome />;

  const provider = activeProviderLabel();
  const session = await getSession();
  const firstName = (session?.name || "operator").split(" ")[0];
  // Display only: which model the agent is configured for, and its fallbacks.
  const model = {
    primary: provider === "gateway" ? modelChain()[0] : (process.env.MSTRMND_MODEL ?? provider),
    fallbacks: provider === "gateway" ? gatewayFallbacks() : [],
  };

  return (
    <AllianceCommand
      provider={provider}
      firstName={firstName}
      model={model}
      attachments={storageBackend() !== "none"}
    />
  );
}
