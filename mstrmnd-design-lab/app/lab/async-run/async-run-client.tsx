"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CALLER_PROFILES,
  DEFAULT_TOOL_CALL_CONCURRENCY,
  FIXTURE_EVENTS,
  FIXTURE_PROMPT,
  KNOWN_TOOLS,
  buildRunStateAtStep,
  checkCallerAllowlist,
  getEffectiveAllowlist,
  selectPendingApprovals,
  type CallerId,
  type ToolCallStatus,
} from "../../../lib/lab/async-run";
import "./async-run.css";

const INITIAL_STEP = 2;
const PLAY_INTERVAL_MS = 1400;

function StatusGlyph({ status }: { status: ToolCallStatus }) {
  switch (status) {
    case "running":
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4.75" stroke="currentColor" strokeWidth="1.25" />
          <circle cx="6" cy="6" r="1.75" fill="currentColor" />
        </svg>
      );
    case "queued":
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <line x1="1.5" y1="3" x2="10.5" y2="3" stroke="currentColor" strokeWidth="1.4" />
          <line x1="1.5" y1="6" x2="10.5" y2="6" stroke="currentColor" strokeWidth="1.4" />
          <line x1="1.5" y1="9" x2="7.5" y2="9" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case "completed":
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="10" height="10" stroke="currentColor" strokeWidth="1.25" />
          <path d="M3.2 6.2L5.1 8.1L8.9 4.1" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case "pending-approval":
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <polygon
            points="6,1 11,6 6,11 1,6"
            stroke="currentColor"
            strokeWidth="1.25"
            fill="none"
          />
        </svg>
      );
    case "refused":
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4.75" stroke="currentColor" strokeWidth="1.25" />
          <line x1="2.8" y1="9.2" x2="9.2" y2="2.8" stroke="currentColor" strokeWidth="1.35" />
        </svg>
      );
  }
}

function statusLabel(status: ToolCallStatus, mode: "background" | "foreground"): string {
  switch (status) {
    case "running":
      return mode === "background" ? "Running in background" : "Running";
    case "queued":
      return "Queued";
    case "completed":
      return "Completed";
    case "pending-approval":
      return "Pending approval";
    case "refused":
      return "Refused by caller allowlist";
  }
}

export function AsyncRunClient() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [step, setStep] = useState<number>(INITIAL_STEP);
  const [caller, setCaller] = useState<CallerId>("owner");
  const [concurrency, setConcurrency] = useState<number>(DEFAULT_TOOL_CALL_CONCURRENCY);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isInView, setIsInView] = useState<boolean>(true);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);
  const [turnFilter, setTurnFilter] = useState<"all" | "turn-1" | "turn-2">("all");

  const totalSteps = FIXTURE_EVENTS.length;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setPrefersReducedMotion(mq.matches);
      if (mq.matches) {
        setIsPlaying(false);
      }
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      const visible = document.visibilityState === "visible";
      setIsTabVisible(visible);
      if (!visible) {
        setIsPlaying(false);
      }
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries[0]?.isIntersecting ?? true;
        setIsInView(intersecting);
        if (!intersecting) {
          setIsPlaying(false);
        }
      },
      { threshold: 0.05 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isPlaying || prefersReducedMotion || !isTabVisible || !isInView) {
      return;
    }
    if (step >= totalSteps) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((prev) => {
        if (prev >= totalSteps) {
          setIsPlaying(false);
          return totalSteps;
        }
        const next = prev + 1;
        if (next >= totalSteps) {
          setIsPlaying(false);
        }
        return next;
      });
    }, PLAY_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isPlaying, prefersReducedMotion, isTabVisible, isInView, step, totalSteps]);

  const runState = useMemo(
    () => buildRunStateAtStep(step, caller, concurrency),
    [step, caller, concurrency],
  );

  const pendingApprovals = useMemo(
    () => selectPendingApprovals(runState, turnFilter === "all" ? undefined : turnFilter),
    [runState, turnFilter],
  );

  const allPendingCount = useMemo(
    () => selectPendingApprovals(runState).length,
    [runState],
  );

  const effectiveAllowlist = useMemo(() => getEffectiveAllowlist(caller), [caller]);
  const activeCallerProfile = useMemo(
    () => CALLER_PROFILES.find((c) => c.id === caller) ?? CALLER_PROFILES[0],
    [caller],
  );

  const handleTogglePlay = () => {
    if (prefersReducedMotion) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (step >= totalSteps) {
      setStep(0);
    }
    setIsPlaying(true);
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setStep((s) => Math.max(0, s - 1));
  };

  const handleNext = () => {
    setIsPlaying(false);
    setStep((s) => Math.min(totalSteps, s + 1));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setStep(0);
  };

  const handleCallerChange = (nextCaller: CallerId) => {
    setIsPlaying(false);
    setCaller(nextCaller);
  };

  return (
    <main ref={rootRef} className="async-run-root mx-auto max-w-6xl px-4 py-8 sm:px-5">
      <header className="mb-6 flex flex-col gap-3 border-b border-[#2b2a2b] pb-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="display-pixel text-[11px] tracking-[0.14em] text-[#a4a4a8]">
            LAB · ASYNC TOOL RUN VIEW
          </span>
          <span
            data-testid="example-data-badge"
            className="mono inline-flex items-center gap-1.5 border border-[#7a7879] bg-[#141416] px-2 py-0.5 text-[11px] font-medium text-[#ededef]"
          >
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
              <polygon points="4,0.5 7.5,4 4,7.5 0.5,4" fill="currentColor" />
            </svg>
            Example data
          </span>
          <span className="mono border border-[#2b2a2b] bg-[#0e0e0e] px-2 py-0.5 text-[11px] text-[#a4a4a8]">
            0 model calls · fixture transcript
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-[#f2f2f4] sm:text-[28px]">
            Async Tool Run View
          </h1>
          <p className="max-w-3xl text-[14px] leading-relaxed text-[#a4a4a8]">
            Scripted agent run showing background tools that land late results{" "}
            <strong className="font-medium text-[#ededef]">in place</strong> on their original
            transcript slots, bounded by <code className="text-[#ededef]">toolCallConcurrency</code>,
            gated by per-caller MCP allowlists, and projected through{" "}
            <code className="text-[#ededef]">selectPendingApprovals</code>.
          </p>
        </div>
      </header>

      <section
        aria-label="Run playback and caller controls"
        className="async-run-panel mb-6 flex flex-col gap-4 p-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrev}
              disabled={step <= 0}
              className="async-run-btn mono"
            >
              Prev step
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={step >= totalSteps}
              className="async-run-btn mono"
            >
              Next step
            </button>
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={prefersReducedMotion}
              aria-pressed={isPlaying}
              data-testid="play-run-btn"
              className="async-run-btn mono"
              title={
                prefersReducedMotion
                  ? "Auto-advance is disabled when prefers-reduced-motion is active"
                  : undefined
              }
            >
              {prefersReducedMotion
                ? "Play run (reduced motion)"
                : isPlaying
                  ? "Pause"
                  : "Play run"}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="async-run-btn mono"
            >
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-[11px] uppercase tracking-[0.08em] text-[#a4a4a8]">
              Caller
            </span>
            <div role="group" aria-label="Caller identity switcher" className="flex flex-wrap gap-1.5">
              {CALLER_PROFILES.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  aria-pressed={caller === profile.id}
                  data-testid={"caller-" + profile.id}
                  onClick={() => handleCallerChange(profile.id)}
                  className="async-run-btn mono"
                >
                  {profile.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-[#222224] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="async-run-scrubber"
              className="mono text-[12px] font-medium text-[#ededef]"
            >
              Step {step} / {totalSteps}
            </label>
            <span
              data-testid="step-caption"
              className="mono text-[12px] text-[#a4a4a8]"
              aria-live="polite"
            >
              {runState.lastEventCaption}
            </span>
          </div>
          <input
            id="async-run-scrubber"
            type="range"
            min={0}
            max={totalSteps}
            step={1}
            value={step}
            onChange={(e) => {
              setIsPlaying(false);
              setStep(Number(e.target.value));
            }}
            className="async-run-range"
          />
          {prefersReducedMotion && (
            <p className="mono text-[11px] text-[#a4a4a8]">
              Reduced motion active: auto-advance is disabled; use Prev step, Next step, or the
              scrubber.
            </p>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Agent run transcript" className="async-run-panel min-w-0 p-4">
          <div className="mb-4 flex flex-col gap-3 border-b border-[#2b2a2b] pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="display-pixel text-[12px] font-semibold tracking-[0.12em] text-[#f2f2f4]">
                Transcript
              </h2>
              <span
                data-testid="entry-count"
                className="mono border border-[#2b2a2b] bg-[#141416] px-2 py-0.5 text-[11px] text-[#c8c8cc]"
              >
                {runState.entries.length} {runState.entries.length === 1 ? "entry" : "entries"} ·
                order locked
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                data-testid="concurrency-readout"
                className="mono border border-[#3a3a3e] bg-[#141416] px-2.5 py-1 text-[11px] text-[#ededef]"
              >
                toolCallConcurrency:{" "}
                <strong>
                  {runState.activeRunningCount}/{runState.toolCallConcurrency}
                </strong>{" "}
                active ({runState.activeBackgroundCount} bg · {runState.activeForegroundCount} fg
                {runState.queuedCount > 0 ? " · " + runState.queuedCount + " queued" : ""})
              </div>
              <div
                role="group"
                aria-label="Tool call concurrency limit"
                className="flex items-center gap-1"
              >
                {[1, 2, 3].map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    aria-pressed={concurrency === limit}
                    aria-label={"Set toolCallConcurrency to " + limit}
                    onClick={() => setConcurrency(limit)}
                    className="async-run-btn mono !min-h-[28px] !px-2 !py-0.5 !text-[11px]"
                  >
                    {limit}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="async-run-subpanel mb-4 p-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="mono text-[11px] uppercase tracking-[0.08em] text-[#a4a4a8]">
                Turn 1 · Operator prompt
              </span>
              <span className="mono text-[11px] text-[#a4a4a8]">
                Caller: {activeCallerProfile.label}
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-[#ededef]">{FIXTURE_PROMPT}</p>
          </div>

          {runState.entries.length === 0 ? (
            <div className="async-run-subpanel p-6 text-center">
              <p className="mono text-[12px] text-[#a4a4a8]">
                No tool calls dispatched yet. Press Next step or Play run to start the fixture.
              </p>
            </div>
          ) : (
            <ol data-testid="transcript-entries" className="flex flex-col gap-3">
              {runState.entries.map((entry) => (
                <li
                  key={entry.callId}
                  data-testid={"entry-" + entry.callId}
                  data-status={entry.status}
                  data-late-landed={entry.lateResultApplied ? "true" : "false"}
                  className="async-run-entry p-3.5"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="mono border border-[#3a3a3e] bg-[#0e0e0e] px-1.5 py-0.5 text-[11px] text-[#c8c8cc]">
                        #{String(entry.slotIndex).padStart(2, "0")}
                      </span>
                      <code className="text-[13px] font-semibold text-[#f4f4f6] break-all">
                        {entry.tool}
                      </code>
                      <span className="mono border border-[#2b2a2b] bg-[#0e0e0e] px-1.5 py-0.5 text-[10px] uppercase tracking-[0.06em] text-[#a4a4a8]">
                        {entry.mode}
                      </span>
                      <span className="mono text-[11px] text-[#9a9a9e]">
                        {entry.turnId} · {entry.status === "refused" ? "refused at step" : entry.status === "queued" ? "queued at step" : "started step"} {entry.startedAtStep}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="async-run-chip" data-status={entry.status}>
                        <StatusGlyph status={entry.status} />
                        {statusLabel(entry.status, entry.mode)}
                      </span>
                      {entry.landedAtStep !== undefined && (
                        <span
                          data-testid={"landed-badge-" + entry.callId}
                          className="mono border border-[#7a7879] bg-[#18181b] px-2 py-0.5 text-[11px] text-[#ededef]"
                        >
                          landed at step {entry.landedAtStep}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-[13px] leading-relaxed text-[#c8c8cc]">
                    {entry.summary}
                  </p>

                  {entry.result && (
                    <div className="mt-2.5 border border-[#2b2a2b] bg-[#0b0b0c] px-3 py-2">
                      <div className="mono mb-0.5 text-[10px] uppercase tracking-[0.08em] text-[#a4a4a8]">
                        {entry.landedAtStep !== undefined
                          ? "In-place late result · slot #" +
                            String(entry.slotIndex).padStart(2, "0") +
                            " preserved"
                          : "Result · completed step " + entry.completedAtStep}
                      </div>
                      <p className="mono text-[12px] leading-relaxed text-[#f2f2f4]">
                        {entry.result}
                      </p>
                    </div>
                  )}

                  {entry.status === "queued" && (
                    <div className="mt-2.5 border border-[#2b2a2b] bg-[#0b0b0c] px-3 py-2">
                      <p className="mono text-[11px] text-[#b4b4b8]">
                        Waiting for concurrency slot ({runState.activeRunningCount}/
                        {runState.toolCallConcurrency} slots occupied).
                      </p>
                    </div>
                  )}

                  {entry.status === "pending-approval" && (
                    <div className="mt-2.5 border border-[#4a4a4f] bg-[#141417] px-3 py-2">
                      <p className="mono text-[11px] text-[#dcdce0]">
                        Held for human approval · projected in Pending approvals (read-only).
                      </p>
                    </div>
                  )}

                  {entry.status === "refused" && (
                    <div className="mt-2.5 border border-[#4a4a4f] bg-[#121214] px-3 py-2">
                      <p className="mono text-[11px] text-[#d4d4d8]">
                        {entry.refusalReason ?? "Refused by caller allowlist"} — caller{" "}
                        <strong className="text-[#f2f2f4]">{activeCallerProfile.label}</strong> is
                        not permitted to invoke{" "}
                        <code className="text-[#f2f2f4]">{entry.tool}</code>.
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <aside className="flex min-w-0 flex-col gap-6">
          <section aria-label="Pending approvals read-only projection" className="async-run-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2a2b] pb-2.5">
              <h2 className="display-pixel text-[12px] font-semibold tracking-[0.12em] text-[#f2f2f4]">
                Pending Approvals
              </h2>
              <span
                data-testid="pending-approvals-count"
                className="mono border border-[#3a3a3e] bg-[#141416] px-2 py-0.5 text-[11px] text-[#ededef]"
              >
                {allPendingCount} pending
              </span>
            </div>

            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="mono text-[11px] text-[#a4a4a8]">
                selectPendingApprovals(state, turnId?)
              </span>
              <span className="mono border border-[#2b2a2b] bg-[#141416] px-1.5 py-0.5 text-[10px] uppercase tracking-[0.06em] text-[#c8c8cc]">
                Read-only
              </span>
            </div>

            <div
              role="group"
              aria-label="Filter pending approvals by turn"
              className="mb-3 flex flex-wrap gap-1.5"
            >
              {(["all", "turn-1", "turn-2"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={turnFilter === t}
                  onClick={() => setTurnFilter(t)}
                  className="async-run-btn mono !min-h-[28px] !px-2 !py-0.5 !text-[11px]"
                >
                  {t === "all" ? "All turns" : t}
                </button>
              ))}
            </div>

            {pendingApprovals.length === 0 ? (
              <div
                data-testid="pending-approvals-empty"
                className="async-run-subpanel p-3"
              >
                <p className="mono text-[12px] text-[#a4a4a8]">
                  No pending approvals
                  {turnFilter !== "all" ? " in " + turnFilter : ""}.
                </p>
              </div>
            ) : (
              <ul data-testid="pending-approvals-list" className="flex flex-col gap-2.5">
                {pendingApprovals.map((block) => (
                  <li key={block.id} className="async-run-subpanel p-3">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                      <code className="text-[12px] font-semibold text-[#f4f4f6]">
                        {block.tool}
                      </code>
                      <span className="mono border border-[#7a7879] bg-[#1c1c20] px-1.5 py-0.5 text-[10px] uppercase text-[#ededef]">
                        {block.turnId} · step {block.requestedAtStep}
                      </span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-[#c8c8cc]">{block.summary}</p>
                    <div className="mt-2 border-t border-[#2b2a2b] pt-2">
                      <span className="mono text-[11px] text-[#a4a4a8]">
                        Routed to {block.decisionInboxRef}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-3 text-[11px] leading-relaxed text-[#a4a4a8]">
              Informational view linked conceptually to Decision Inbox. No inline decision buttons
              here; advance to step 8 to replay fixture resolution.
            </p>
          </section>

          <section aria-label="Per-caller MCP tool allowlist" className="async-run-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2b2a2b] pb-2.5">
              <h2 className="display-pixel text-[12px] font-semibold tracking-[0.12em] text-[#f2f2f4]">
                Caller MCP Allowlist
              </h2>
              <span className="mono border border-[#3a3a3e] bg-[#141416] px-2 py-0.5 text-[11px] text-[#ededef]">
                {effectiveAllowlist.length}/{KNOWN_TOOLS.length} allowed
              </span>
            </div>

            <p className="mb-3 text-[12px] text-[#a4a4a8]">
              Active caller:{" "}
              <strong className="font-medium text-[#ededef]">{activeCallerProfile.label}</strong>{" "}
              — {activeCallerProfile.roleSummary}. Unknown callers and unknown tools fail closed.
            </p>

            <ul data-testid="allowlist-table" className="flex flex-col gap-1.5">
              {KNOWN_TOOLS.map((toolDef) => {
                const check = checkCallerAllowlist(caller, toolDef.name);
                return (
                  <li
                    key={toolDef.name}
                    className="flex items-center justify-between gap-2 border border-[#222224] bg-[#111113] px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <code className="block truncate text-[12px] text-[#ededef]">
                        {toolDef.name}
                      </code>
                      <span className="mono text-[10px] uppercase tracking-[0.06em] text-[#9a9a9e]">
                        {toolDef.mode}
                        {toolDef.requiresApproval ? " · human gate" : ""}
                      </span>
                    </div>
                    <span
                      className="mono inline-flex shrink-0 items-center gap-1 border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.04em]"
                      style={
                        check.allowed
                          ? {
                              borderColor: "#d8d8d8",
                              backgroundColor: "#e4e4e8",
                              color: "#050505",
                              fontWeight: 600,
                            }
                          : {
                              borderColor: "#4a4a4f",
                              backgroundColor: "#141416",
                              color: "#c8c8cc",
                            }
                      }
                    >
                      {check.allowed ? "Allowed" : "Refused"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>

      <footer className="mt-6 border-t border-[#222224] pt-4">
        <p className="mono text-[11px] leading-relaxed text-[#a4a4a8]">
          Example data · Preview-only prototype · 0 new npm dependencies · ai@7.1.0 &amp;
          @ai-sdk/react@4.0.195 unchanged · selectPendingApprovals mirrors Apache-2.0 vercel/eve
          documented semantics.
        </p>
      </footer>
    </main>
  );
}
