import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth";
import { pluginsEnabled } from "@/lib/plugins/flag";
import { getPluginsState } from "@/lib/plugins/service";
import { PluginsView } from "./plugins-view";

export const dynamic = "force-dynamic";

export default async function PluginsPage() {
  if (!pluginsEnabled()) notFound();
  const session = await getSession();
  if (!session) notFound();
  let state: Awaited<ReturnType<typeof getPluginsState>> | null = null;
  let error: string | null = null;
  try {
    state = await getPluginsState(session);
  } catch (err) {
    console.error("[plugins] load failed", err instanceof Error ? err.message : err);
    error = "Plugin storage isn't reachable on this deployment.";
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <span className="label">Registry · MCP first</span>
        <h1 className="display-pixel-circle text-2xl font-medium tracking-tight text-foreground">Plugins</h1>
        <p className="text-muted max-w-2xl leading-relaxed">
          Connect your own agents and tools. Connected MCP servers become tools Maestro can use in chat; your
          Grok Bot, Muse or coding agents can hand work to Maestro with an agent key. Tokens are encrypted at
          rest and never shown again.
        </p>
      </section>
      {state ? <PluginsView initial={JSON.parse(JSON.stringify(state))} /> : <p className="text-sm text-muted">{error}</p>}
    </div>
  );
}
