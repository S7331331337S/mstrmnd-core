import Link from "next/link";
import type { ReactNode } from "react";
import { getAttachmentStatus } from "@/lib/attachment-status";
import { getSession } from "@/lib/auth";
import {
  getDashboardStatus,
  type DashboardStatus,
} from "@/lib/dashboard-status";

/**
 * Dashboard — first slice (track C). Session-gated by the (app) layout +
 * proxy: unauthenticated requests 307 to /sign-in, so this page is never
 * public. Scoped to the signed-in workspace; SessionUser has no role field
 * (known #90 gap), so this is a session + workspace gate, not a role check.
 *
 * Framing: this page is the window into the hub — the Mstrmnd
 * intelligence layer, which everything connects to. Shape: layers →
 * unified polyharness → intelligence layer (hub). The layers (cloud agents,
 * local Hermes, OS, gateway, sandbox) fuse through our unified polyharness
 * into the hub; Hermes + Maestro in core are the source of truth for agent
 * state — the workflow engine's run/step state, the audit-event /
 * policy-decision contracts, and the agent sessions. The Vercel surfaces
 * (Agent Runs, runtime errors, MCP metrics, Gateway usage) are the
 * operating/fusion layer — where the polyharness fuses the layers — not the
 * brain, and not just hosting, so they sit below the hub. Hermes is our
 * agent in core; Vercel is where we operate to fuse the layers, a platform
 * we operate on and will partner with, not a harness we depend on.
 *
 * Honesty rule: a section is LIVE only when its numbers are read from this
 * server runtime on this request. Everything else is labelled NOT YET LIVE
 * with the specific unblocker — no seeded, sampled, or demo data anywhere.
 */

export const dynamic = "force-dynamic";

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.max(1, Math.round((Date.now() - then) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function LiveBadge() {
  return (
    <span className="label shrink-0">
      <span className="text-accent">● live</span>
    </span>
  );
}

function NotLiveBadge() {
  return (
    <span className="label shrink-0">
      <span className="text-warn">○ not yet live</span>
    </span>
  );
}

function Cell({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="bg-surface px-4 py-3 flex flex-col gap-1">
      <span className="label">{label}</span>
      <span className="text-sm text-foreground leading-relaxed">{children}</span>
    </div>
  );
}

function Unblocker({ children }: { children: ReactNode }) {
  return (
    <div className="bg-surface px-4 py-3 flex flex-col gap-1">
      <span className="label">Unblocker</span>
      <p className="text-sm text-muted leading-relaxed">{children}</p>
    </div>
  );
}

function Section({
  eyebrow,
  title,
  intro,
  live,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  live: boolean;
  children: ReactNode;
}) {
  return (
    <section className="border border-line bg-surface">
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 h-10">
        <span className="label-grid">{title}</span>
        {live ? <LiveBadge /> : <NotLiveBadge />}
      </div>
      <p className="text-sm text-muted leading-relaxed px-4 py-3 border-b border-line">
        <span className="label mr-2">{eyebrow}</span>
        {intro}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-line">
        {children}
      </div>
    </section>
  );
}

function shortSha(sha: string | null): string {
  return sha ? sha.slice(0, 7) : "—";
}

export default async function DashboardPage() {
  const session = await getSession();
  const status: DashboardStatus | null = session
    ? await getDashboardStatus(session.workspaceId)
    : null;
  const attachments = getAttachmentStatus();

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <span className="label">System status · monitoring · agent monitoring</span>
        <h1 className="display-pixel text-2xl font-medium tracking-tight text-foreground">
          Dashboard
        </h1>
        <p className="text-muted max-w-2xl leading-relaxed">
          The window into the hub: the Mstrmnd intelligence layer, which everything
          connects to. The layers — cloud agents, local Hermes, OS, gateway, sandbox —
          fuse through our unified polyharness into the hub, and Hermes + Maestro in
          core are the source of truth for agent state. The Vercel surfaces below are
          the operating/fusion layer where the polyharness fuses them. Not the brain,
          and not just hosting. Sections marked live are read from this server runtime on
          this request; sections marked not yet live name the exact thing
          that has to exist before they can turn on. Nothing here is seeded
          or demo data.
        </p>
        <p className="text-muted max-w-2xl leading-relaxed text-xs">
          Session-gated to the signed-in workspace
          {session ? (
            <>
              {" "}
              (<span className="mono text-foreground">{session.email}</span> ·{" "}
              <span className="mono text-foreground">{session.workspaceId}</span>
              )
            </>
          ) : null}
          . There is no role check: SessionUser carries no role field (known
          #90 gap), so the gate is session + workspace, not workspace-owner-only
          by role.
        </p>
      </section>

      <Section
        eyebrow="1 · The hub — intelligence layer"
        title="Intelligence layer"
        intro="The hub everything connects to, before the operating layer. Hermes is our agent in core; Maestro is the eve agent running in this app (roster on /runs). The layers fuse through our unified polyharness into this hub — layers → polyharness → intelligence layer. What is readable from this server runtime is live below; what is not has its reason named."
        live
      >
        <Cell label="Maestro agent">
          Root orchestrator + subagents researcher, critic, memory-keeper;
          skills critique-loop, research-protocol, vgpu (agent definition,
          from the repo)
        </Cell>
        <Cell label="Maestro model">
          {status ? (
            <>
              <span className="mono text-xs">{status.model.primary}</span>
              {" · "}
              {status.model.provider}
            </>
          ) : (
            "—"
          )}
        </Cell>
        <Cell label="Maestro sessions">
          eve keeps transcripts server-side (Workflow world, 30 idle days),
          and this app now keeps a server-side session list in Postgres (
          <span className="mono text-xs">chat_sessions</span>, written on
          session change) — see &ldquo;Maestro sessions&rdquo; below. The
          per-browser localStorage cursor is only the resume pointer now.
        </Cell>
        <Unblocker>
          Hermes runs, workflow runs, and the audit/policy record are not
          yet live here. Hermes and the durable workflow engine live in{" "}
          <span className="mono text-xs">packages/intelligence-core</span>,
          which mstrmnd-os does not depend on — no{" "}
          <span className="mono text-xs">@mstrmnd/*</span> import exists in
          this app. The engine&apos;s run store is file-backed (
          <span className="mono text-xs">.mstrmnd/runs/</span>) and Vercel
          functions are read-only, so it cannot be read from this runtime
          even if it were imported. The audit-event contract exists in{" "}
          <span className="mono text-xs">packages/schemas/src/audit.ts</span>{" "}
          but no writer/reader is wired into the OS; the Board audit (
          <span className="mono text-xs">lib/board-audit.ts</span>) is
          file-append only and falls back to the function log on Vercel.
          Unblocker: the #65 store decision — persist runs, steps, and
          audit/policy verdicts to Neon (one store, not a file per host) —
          plus a server route in the OS that reads them workspace-scoped.
        </Unblocker>
      </Section>

      {status ? (
        <Section
          eyebrow="2 · System status"
          title="Health"
          intro="Deployment, session, model, and memory state as this server sees them right now."
          live
        >
          <Cell label="Deployment environment">
            {status.deployment.env ?? "not on Vercel (local dev)"}
          </Cell>
          <Cell label="Project">
            {status.deployment.project ?? "—"}
          </Cell>
          <Cell label="Commit">
            <span className="mono text-xs">
              {shortSha(status.deployment.commitSha)}
              {status.deployment.commitRef
                ? ` · ${status.deployment.commitRef}`
                : ""}
            </span>
          </Cell>
          <Cell label="Deployment URL">
            {status.deployment.url ? (
              <span className="mono text-xs">{status.deployment.url}</span>
            ) : (
              "—"
            )}
          </Cell>
          <Cell label="Model provider">{status.model.provider}</Cell>
          <Cell label="Model chain">
            <span className="mono text-xs">{status.model.primary}</span>
            {status.model.fallbacks.length > 0 && (
              <span className="text-muted">
                {" "}
                →{" "}
                <span className="mono text-xs">
                  {status.model.fallbacks.join(" → ")}
                </span>
              </span>
            )}
          </Cell>
          <Cell label="Gateway model catalog">
            {status.model.catalogCount} models · source:{" "}
            <span className="mono text-xs">{status.model.catalogSource}</span>
            {status.model.catalogSource !== "live" && (
              <span className="text-muted">
                {" "}
                (built-in snapshot or stale cache — the Gateway could not be
                reached)
              </span>
            )}
          </Cell>
          <Cell label="Third-Mind memory">
            {status.memory.available ? (
              <>
                {status.memory.backend === "postgres"
                  ? "Postgres (Neon)"
                  : "file-backed (local dev)"}{" "}
                · {status.memory.observations.length} most recent shown below
              </>
            ) : (
              <span className="text-warn">{status.memory.error}</span>
            )}
          </Cell>
          <Cell label="Chat attachments">
            {attachments.backend}
            {attachments.backend === "none" && attachments.fix ? (
              <span className="text-muted"> — {attachments.fix}</span>
            ) : null}
          </Cell>
        </Section>
      ) : (
        <Section
          eyebrow="2 · System status"
          title="Health"
          intro="No session — the (app) layout redirects here, so this state should not render in production."
          live={false}
        >
          <Unblocker>Sign in to load live status.</Unblocker>
        </Section>
      )}

      <Section
        eyebrow="3 · Operating layer"
        title="Agent Runs"
        intro="Operating/fusion layer — where the cloud agents, gateway, sandbox, and OS fuse into our own engine. Not the brain, and not just hosting. Per-session trigger, duration, token usage, turns, model/tool calls, per-step timing, and runtime errors correlated to the failing step (eve Agent Runs)."
        live={false}
      >
        <Unblocker>
          No Agent Runs source is wired into this app: there is no eve
          agent-runs export policy (<span className="mono text-xs">agent/instrumentation/agent-runs.ts</span>{" "}
          does not exist), no OTel registration in{" "}
          <span className="mono text-xs">instrumentation.ts</span>, and no
          Vercel API token configured on the project (
          <span className="mono text-xs">VERCEL_TOKEN</span> is{" "}
          {status?.vercelTokenConfigured ? "set" : "not set"}). Unblocker: add{" "}
          <span className="mono text-xs">VERCEL_TOKEN</span> to the
          mstrmnd-core project and read runs via the Vercel MCP{" "}
          <span className="mono text-xs">list_agent_runs</span> tool or{" "}
          <span className="mono text-xs">vercel agent-runs</span>, or wire the
          eve agentRuns export policy so traces land where this page can query
          them. Until then, runs are only visible in the Vercel dashboard.
        </Unblocker>
      </Section>

      <Section
        eyebrow="4 · Operating layer"
        title="Runtime errors"
        intro="Operating/fusion layer — where the cloud agents, gateway, sandbox, and OS fuse into our own engine. Not the brain, and not just hosting. Grouped production error clusters first, then raw runtime logs."
        live={false}
      >
        <Unblocker>
          No error source is readable from this runtime: the Vercel MCP{" "}
          <span className="mono text-xs">get_runtime_errors</span> /{" "}
          <span className="mono text-xs">get_runtime_logs</span> tools need a
          Vercel token or MCP OAuth connection, and no log drain is configured
          (a drain needs a Pro plan). Unblocker: set{" "}
          <span className="mono text-xs">VERCEL_TOKEN</span> on the project and
          add a server route that calls the Vercel API, or connect the Vercel
          MCP server and let the watcher agent pull clusters on a schedule.
          Error clusters must be persisted (Vercel retention is days) — see
          the #65 store decision for where verdicts live.
        </Unblocker>
      </Section>

      <Section
        eyebrow="5 · Operating layer"
        title="MCP metrics"
        intro="Operating/fusion layer — where the cloud agents, gateway, sandbox, and OS fuse into our own engine. Not the brain, and not just hosting. Tool-call volume, failure reasons, P50/P75/P95 latency, and client usage for Maestro (/eve/v1/mcp) and mcp.mstrmnd.dev."
        live={false}
      >
        <Cell label="Maestro MCP flag">
          {status?.pluginsOn
            ? "on (MSTRMND_PLUGINS=1)"
            : "off — /eve/v1/mcp answers 401 for every request while the flag is off"}
        </Cell>
        <Unblocker>
          No MCP telemetry is collected: the MCP routes do not register{" "}
          <span className="mono text-xs">mcp-handler</span> OTel spans (the
          gap analysis §6 check — whether the plugin host uses{" "}
          <span className="mono text-xs">mcp-handler</span> ≥2.4.0 — is still
          open), and there is no Vercel token to read the MCP observability
          tab. Unblocker: adopt{" "}
          <span className="mono text-xs">mcp-handler</span> ≥2.4.0 +{" "}
          <span className="mono text-xs">registerMcpOTel</span> on the MCP
          routes, then read the tab via{" "}
          <span className="mono text-xs">VERCEL_TOKEN</span>. mcp.mstrmnd.dev
          is a separate service with its own single shared Bearer token — its
          per-caller usage cannot be split until that token is split (gating
          audit item 4).
        </Unblocker>
      </Section>

      <Section
        eyebrow="6 · Operating layer"
        title="Gateway usage"
        intro="Operating/fusion layer — where the cloud agents, gateway, sandbox, and OS fuse into our own engine. Not the brain, and not just hosting. Cost, tokens, and volume by model; per-request cost where available."
        live={false}
      >
        <Unblocker>
          No usage source is readable from this runtime: the Custom Reporting
          API (<span className="mono text-xs">/v1/report</span>) needs a
          Gateway/ Vercel token and is a Pro/Enterprise beta, and per-request
          cost (<span className="mono text-xs">providerMetadata.gateway.cost</span>)
          is not persisted anywhere in this app. Unblocker: set{" "}
          <span className="mono text-xs">VERCEL_TOKEN</span> (or an AI Gateway
          key) on the project, confirm the plan gate for the Reporting API, and
          add a server route that fetches <span className="mono text-xs">/v1/report</span>{" "}
          grouped by model. Until then, usage is only visible in the AI Gateway
          dashboard.
        </Unblocker>
      </Section>

      {status ? (
        <Section
          eyebrow="7 · The hub — intelligence layer"
          title="Maestro sessions"
          intro="The server-side session list (Postgres chat_sessions, written on session change) — the same list in every browser, not the per-browser localStorage cursor. Live only when the store actually returns rows; an empty list means no sessions have been recorded yet, not an error."
          live={status.sessions.available && status.sessions.latest.length > 0}
        >
          {status.sessions.available ? (
            status.sessions.latest.length > 0 ? (
              status.sessions.latest.map((s) => (
                <Cell key={s.sessionId} label={s.title || "Untitled chat"}>
                  <span className="mono text-xs">{s.sessionId}</span>
                  {" · "}
                  {timeAgo(s.updatedAt)}
                </Cell>
              ))
            ) : (
              <Cell label="No sessions recorded yet">
                The session store is reachable but no Maestro chat has been
                recorded in this workspace yet — start a chat and it appears
                here.
              </Cell>
            )
          ) : (
            <Unblocker>
              The session store is unavailable
              {status.sessions.error ? `: ${status.sessions.error}` : ""}.
              Unblocker: no database on this deployment — set{" "}
              <span className="mono text-xs">DATABASE_URL</span> (Neon) so{" "}
              <span className="mono text-xs">chat_sessions</span> can be
              created, or run the migration mirror for it (see{" "}
              <span className="mono text-xs">lib/chat-history.ts</span>).
            </Unblocker>
          )}
        </Section>
      ) : (
        <Section
          eyebrow="7 · The hub — intelligence layer"
          title="Maestro sessions"
          intro="No session — the (app) layout redirects here, so this state should not render in production."
          live={false}
        >
          <Unblocker>Sign in to load live status.</Unblocker>
        </Section>
      )}

      {status ? (
        <Section
          eyebrow="8 · Model status"
          title="Model health"
          intro="Per-model status for Mstrmnd's curated chain, checked against the live gateway catalog. A model the catalog doesn't list shows as unlisted — not an error; the chain falls back to the next listed model at runtime."
          live={status.modelHealth.catalogSource !== "snapshot"}
        >
          {status.modelHealth.models.map((m) => (
            <Cell
              key={m.id}
              label={m.primary ? "Primary" : "Fallback"}
            >
              <span className="mono text-xs">{m.id}</span>
              {" · "}
              {m.inCatalog ? (
                "listed in the gateway catalog"
              ) : (
                <span className="text-warn">
                  unlisted in the gateway catalog
                </span>
              )}
            </Cell>
          ))}
          <Cell label="Gateway model catalog">
            {status.modelHealth.catalogCount} models · source:{" "}
            <span className="mono text-xs">
              {status.modelHealth.catalogSource}
            </span>
            {status.modelHealth.catalogSource === "snapshot" && (
              <span className="text-muted">
                {" "}
                (built-in snapshot — the Gateway could not be reached)
              </span>
            )}
          </Cell>
        </Section>
      ) : (
        <Section
          eyebrow="8 · Model status"
          title="Model health"
          intro="No session — the (app) layout redirects here, so this state should not render in production."
          live={false}
        >
          <Unblocker>Sign in to load live status.</Unblocker>
        </Section>
      )}

      {status?.memory.available && status.memory.observations.length > 0 && (
        <section className="border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line px-4 h-10">
            <span className="label-grid">Latest Third-Mind observations</span>
            <LiveBadge />
          </div>
          <ul className="divide-y divide-line">
            {status.memory.observations.map((obs) => (
              <li key={obs.id} className="px-4 py-3 flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="mono text-xs text-foreground">{obs.key}</span>
                  <span className="label">
                    {obs.agent} · {timeAgo(obs.createdAt)}
                  </span>
                </div>
                <p className="text-xs text-muted leading-relaxed line-clamp-2">
                  {obs.content}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 h-10">
          <span className="label-grid">Quick actions</span>
          <span className="label">existing pages</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-line">
          <Link href="/runs" className="bg-surface px-4 py-3 flex flex-col gap-1 hover:bg-surface-2">
            <span className="label">Agents</span>
            <span className="text-sm text-foreground">Alliance roster and stack →</span>
          </Link>
          <Link href="/cockpit" className="bg-surface px-4 py-3 flex flex-col gap-1 hover:bg-surface-2">
            <span className="label">Cockpit</span>
            <span className="text-sm text-foreground">Board writeback drafts →</span>
          </Link>
          <Link href="/memory" className="bg-surface px-4 py-3 flex flex-col gap-1 hover:bg-surface-2">
            <span className="label">Third-Mind</span>
            <span className="text-sm text-foreground">Full shared observation layer →</span>
          </Link>
          <Link href="/plugins" className="bg-surface px-4 py-3 flex flex-col gap-1 hover:bg-surface-2">
            <span className="label">Plugins</span>
            <span className="text-sm text-foreground">Agent keys and MCP connections →</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
