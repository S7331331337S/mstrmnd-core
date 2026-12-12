import { loadBoardAudit, loadPinnedRepos, loadSlackPulse, type Pane } from "@/lib/cockpit";

/**
 * Read-only Cockpit (#91): Slack pulse, pinned repos, Board audit/writebacks.
 * Each pane degrades on its own; there are no approve/post/send controls.
 * Inline fixture matches WRITEBACK_DRAFT_EXAMPLE from @mstrmnd/schemas
 * (packages/schemas/src/writeback.ts). mstrmnd-os does not yet depend on
 * @mstrmnd/schemas; prefer package import once workspace dep is wired.
 */

export const dynamic = "force-dynamic";

/** Fixture matching WRITEBACK_DRAFT_EXAMPLE exactly (inline — no @mstrmnd/schemas dep). */
const WRITEBACK_DRAFT_EXAMPLE = {
  decision:
    "Board Expo moves to New Architecture this week; EAS production profile gated behind TestFlight.",
  owners: ["CoS", "Board eng"],
  thisWeek: [
    "Install expo-upgrade + expo-dev-client skills and run New Arch checklist",
    "Add eas-workflows PR preview build for Board",
    "Draft TestFlight submit path via eas-app-stores (no silent Slack)",
  ] as [string, string, string],
  sessionId: "board-2026-09-05-a",
  repoHints: ["Board", "S7331331337S/skills"],
  source: "board" as const,
  status: "draft" as const,
  silentSendForbidden: true as const,
};

function PaneShell<T>({ title, pane, children }: { title: string; pane: Pane<T>; children: (items: T[]) => React.ReactNode }) {
  return (
    <section className="border border-line bg-surface flex flex-col min-w-0">
      <div className="flex items-center justify-between border-b border-line px-4 h-10">
        <span className="label-grid">{title}</span>
        <span className="label">{pane.source}</span>
      </div>
      {pane.state === "ok" ? (
        pane.items.length > 0 ? children(pane.items) : <p className="px-4 py-3 text-sm text-muted">Nothing to show.</p>
      ) : (
        <p className="px-4 py-3 text-sm text-muted leading-relaxed">Unavailable: {pane.reason}</p>
      )}
    </section>
  );
}

export default async function CockpitPage() {
  const draft = WRITEBACK_DRAFT_EXAMPLE;
  const env = process.env;
  const [slack, repos, audit] = await Promise.all([loadSlackPulse(env), loadPinnedRepos(env), loadBoardAudit()]);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <span className="label">Operator writeback · read-only</span>
        <h1 className="display-pixel text-2xl font-medium tracking-tight text-foreground">
          Cockpit
        </h1>
        <p className="text-muted max-w-2xl leading-relaxed">
          Read-only operator view: Mastermind pulse, pinned repos, and Board
          audit and writebacks. No approve, post, or send controls. CoS owns
          every mutation outside this view.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <PaneShell title="Mastermind pulse" pane={slack}>
          {(items) => (
            <ul className="divide-y divide-line">
              {items.map((m) => (
                <li key={m.ts} className="px-4 py-3 flex flex-col gap-1">
                  <a href={m.link} className="text-sm text-foreground hover:underline line-clamp-3">{m.text || "(no text)"}</a>
                  <span className="label">{m.user} · {m.replies} replies</span>
                </li>
              ))}
            </ul>
          )}
        </PaneShell>

        <PaneShell title="Pinned repos" pane={repos}>
          {(items) => (
            <ul className="divide-y divide-line">
              {items.map((r) => (
                <li key={r.repo} className="px-4 py-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <a href={"https://github.com/" + r.repo} className="mono text-xs text-foreground hover:underline truncate">{r.repo}</a>
                    <span className="mono text-[10px] border border-line px-1.5 py-0.5">CI {r.ci}</span>
                  </div>
                  <span className="label">{r.openIssues} issues · {r.openPulls.length} PRs</span>
                  {r.openPulls.slice(0, 3).map((pr) => (
                    <a key={pr.number} href={pr.url} className="text-xs text-muted hover:underline truncate">#{pr.number} {pr.title}</a>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </PaneShell>

        <PaneShell title="Board audit" pane={audit}>
          {(items) => (
            <ul className="divide-y divide-line">
              {items.map((a) => (
                <li key={a.at} className="px-4 py-3 mono text-xs">{a.at} · {a.action} · {a.allowed ? "allowed" : "denied"}</li>
              ))}
            </ul>
          )}
        </PaneShell>
      </div>

      <section className="border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 h-10">
          <span className="label-grid">Writeback draft</span>
          <span className="label">
            fixture ·{" "}
            <span className="text-foreground border border-line px-1.5 py-0.5 mono text-[10px]">
              {draft.status}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-line border-b border-line">
          <div className="bg-surface px-4 py-3 flex flex-col gap-1 sm:col-span-2">
            <span className="label">Decision</span>
            <p className="text-sm text-foreground leading-relaxed">
              {draft.decision}
            </p>
          </div>

          <div className="bg-surface px-4 py-3 flex flex-col gap-1">
            <span className="label">Owners</span>
            <div className="flex flex-wrap gap-1">
              {draft.owners.map((owner) => (
                <span
                  key={owner}
                  className="mono text-[10px] text-foreground border border-line px-1.5 py-0.5"
                >
                  {owner}
                </span>
              ))}
            </div>
          </div>

          <div className="bg-surface px-4 py-3 flex flex-col gap-1">
            <span className="label">Session</span>
            <span className="mono text-xs text-foreground">{draft.sessionId}</span>
          </div>

          <div className="bg-surface px-4 py-3 flex flex-col gap-1">
            <span className="label">Source</span>
            <span className="mono text-xs text-foreground">{draft.source}</span>
          </div>

          <div className="bg-surface px-4 py-3 flex flex-col gap-1">
            <span className="label">Repo hints</span>
            <div className="flex flex-wrap gap-1">
              {draft.repoHints.map((hint) => (
                <span
                  key={hint}
                  className="mono text-[10px] text-faint border border-line px-1.5 py-0.5"
                >
                  {hint}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="border-b border-line">
          <div className="flex items-center justify-between border-b border-line px-4 h-10">
            <span className="label-grid">This week</span>
            <span className="label">{draft.thisWeek.length} actions</span>
          </div>
          <ol className="divide-y divide-line">
            {draft.thisWeek.map((item, i) => (
              <li
                key={item}
                className="px-4 py-3 flex items-start gap-3 text-sm text-foreground/90 leading-relaxed"
              >
                <span className="label shrink-0 pt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <span>{item}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="px-4 py-3 flex flex-col gap-1">
          <span className="label">Silent send</span>
          <p className="text-sm text-muted leading-relaxed">
            {draft.silentSendForbidden
              ? "silentSendForbidden = true — Board never posts; no silent/auto Slack from this draft."
              : "Silent send allowed"}
          </p>
        </div>
      </section>
    </div>
  );
}
