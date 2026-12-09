import Link from "next/link";
import { AllianceCommand } from "@/app/_components/alliance-command";
import { MonitorView } from "@/app/_components/os/monitor-view";
import { WorkspaceTabs } from "@/app/_components/os/workspace-tabs";
import { Badge } from "@/app/_components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/_components/ui/card";
import { activeProviderLabel, gatewayFallbacks } from "@/agent/lib/model";
import { getSession } from "@/lib/auth";
import { getAttachmentStatus } from "@/lib/attachment-status";
import { getDashboardStatus } from "@/lib/dashboard-status";
import { modelChain } from "@/lib/models/select";
import { getRuntimeStatus } from "@/lib/runtime-status";
import { storageBackend } from "@/lib/attachment-store";

export const dynamic = "force-dynamic";

/**
 * The unified workspace — one internal dev surface for Steele, so he stops
 * having a million tabs open. Three rooms in one place (S16: interfaces as
 * physical, navigable spaces): Control (the operator control pane), Chat
 * (Maestro — the same conversation as the home route), Monitor (streaming
 * subagent activity).
 *
 * Session-gated by the (app) layout + proxy: unauthenticated requests 307
 * to /sign-in, so this page is never public. Scoped to the signed-in
 * workspace; SessionUser has no role field (known #90 gap), so this is a
 * session + workspace gate, not a role check.
 *
 * Framing: layers → unified polyharness → Mstrmnd intelligence layer (hub).
 * Hermes is our agent in core; Vercel is the operating/fusion layer where
 * the layers fuse into our own engine — a platform we operate on and will
 * partner with, not a harness we depend on and not mere hosting.
 *
 * Honesty rule: a cell is LIVE only when read from this server runtime on
 * this request. Everything else is labelled not yet live with its
 * unblocker. No seeded, sampled, or demo data anywhere.
 */

function shortSha(sha: string | null): string {
  return sha ? sha.slice(0, 7) : "—";
}

function ControlPane({
  status,
  runtime,
  attachments,
  email,
}: {
  status: Awaited<ReturnType<typeof getDashboardStatus>> | null;
  runtime: ReturnType<typeof getRuntimeStatus>;
  attachments: ReturnType<typeof getAttachmentStatus>;
  email: string;
}) {
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div>
        <h2 className="text-lg font-medium tracking-tight text-foreground">Control</h2>
        <p className="text-sm text-muted">
          The operator control pane — the system as this server sees it right
          now. Signed in as <span className="font-mono text-xs text-foreground">{email}</span>.{" "}
          <Link href="/dashboard" className="underline underline-offset-2">
            Full dashboard →
          </Link>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              System status <Badge variant="secondary">● live</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <span className="text-muted">Deployment: </span>
              {status ? (
                <>
                  {status.deployment.env ?? "local"} ·{" "}
                  <span className="font-mono text-xs">{shortSha(status.deployment.commitSha)}</span>
                  {status.deployment.commitRef ? ` · ${status.deployment.commitRef}` : ""}
                </>
              ) : (
                "—"
              )}
            </p>
            <p>
              <span className="text-muted">Model: </span>
              {status ? (
                <>
                  <span className="font-mono text-xs">{status.model.primary}</span> ·{" "}
                  {status.model.provider}
                </>
              ) : (
                "—"
              )}
            </p>
            <p>
              <span className="text-muted">Gateway catalog: </span>
              {status
                ? `${status.model.catalogCount} models · ${status.model.catalogSource}`
                : "—"}
            </p>
            <p>
              <span className="text-muted">Third-Mind: </span>
              {status
                ? `${status.memory.backend}${status.memory.available ? "" : " (unavailable)"} · ${status.memory.observations.length} recent observations`
                : "—"}
            </p>
            <p>
              <span className="text-muted">Vercel token: </span>
              {status
                ? status.vercelTokenConfigured
                  ? "configured"
                  : "not configured — Agent Runs, errors, MCP metrics, Gateway usage stay not-yet-live"
                : "—"}
            </p>
            <p>
              <span className="text-muted">Plugins (Maestro MCP): </span>
              {status ? (status.pluginsOn ? "on" : "off") : "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              Runtime — sandboxes, drives, images <Badge variant="secondary">● live</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <span className="text-muted">Sandbox provider: </span>
              <span className="font-mono text-xs">{runtime.sandboxProvider}</span>
              <span className="text-muted"> (build-time config)</span>
            </p>
            <p>
              <span className="text-muted">Sandbox network: </span>
              <span className="font-mono text-xs">{runtime.sandboxNetwork}</span>
            </p>
            <p>
              <span className="text-muted">Sandbox image: </span>
              {runtime.sandboxImage ? (
                <span className="font-mono text-xs">{runtime.sandboxImage}</span>
              ) : (
                "default (no override set)"
              )}
            </p>
            <p>
              <span className="text-muted">Database: </span>
              {runtime.database ? "Postgres (Neon)" : "not configured"}
            </p>
            <p>
              <span className="text-muted">Attachments: </span>
              {attachments.backend}
              {attachments.backend === "none" && attachments.fix ? (
                <span className="text-muted"> — {attachments.fix}</span>
              ) : null}
            </p>
            <p className="text-muted">
              Drives, the TUI, and media images have no live state to read
              yet — they are labelled not-yet-live in the Monitor tab with
              their unblockers.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">The two surfaces</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
          <p>
            <span className="text-foreground">Internal — this workspace.</span>{" "}
            Control, chat, and monitor in one place. The dashboard at{" "}
            <Link href="/dashboard" className="underline underline-offset-2">
              /dashboard
            </Link>{" "}
            is the detailed control pane; the monitor is the streaming view.
          </p>
          <p>
            <span className="text-foreground">External — the product interface.</span>{" "}
            Maestro chat with the artifacts canvas (the Tempo shape: a canvas
            on production code, agents and humans collaborating on the same
            code), model health, and server-side history. Agents use it
            through MCP; humans through the chat.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default async function WorkspacePage() {
  const session = await getSession();
  const status = session ? await getDashboardStatus(session.workspaceId) : null;
  const runtime = getRuntimeStatus();
  const attachments = getAttachmentStatus();
  const provider = activeProviderLabel();
  const firstName = (session?.name || "operator").split(" ")[0];
  const model = {
    primary: provider === "gateway" ? modelChain()[0] : (process.env.MSTRMND_MODEL ?? provider),
    fallbacks: provider === "gateway" ? gatewayFallbacks() : [],
  };

  return (
    <WorkspaceTabs
      control={
        <ControlPane
          status={status}
          runtime={runtime}
          attachments={attachments}
          email={session?.email ?? "—"}
        />
      }
      chat={
        <AllianceCommand
          provider={provider}
          firstName={firstName}
          model={model}
          attachments={storageBackend() !== "none"}
        />
      }
      monitor={
        <MonitorView
          observations={status?.memory.observations ?? []}
          vercelTokenConfigured={status?.vercelTokenConfigured ?? false}
        />
      }
    />
  );
}
