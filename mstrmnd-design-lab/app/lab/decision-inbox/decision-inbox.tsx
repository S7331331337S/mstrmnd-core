"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import {
  EXAMPLE_LABEL,
  diffOf,
  initialState,
  isActionable,
  keyAction,
  moveSelection,
  rawTrace,
  receiptParts,
  receiptText,
  rerunQueue,
  resolveItem,
  runOf,
  selectItem,
  showResolvedTrace,
  selectionFocusTarget,
  toggleView,
  type FocusSpot,
  type InboxState,
  type ExampleRun,
  type Outcome,
} from "@/lib/lab/decision-inbox";

type Action =
  | { type: "select"; index: number; focus: boolean }
  | { type: "move"; delta: 1 | -1 }
  | { type: "toggle" }
  | { type: "resolve"; outcome: Outcome }
  | { type: "rerun" };

type Ui = InboxState & { focusTick: number; focusWhere: "selection" | "receipt" | null };

function reducer(ui: Ui, a: Action): Ui {
  switch (a.type) {
    case "select": {
      const s = selectItem(ui, a.index);
      return { ...s, focusTick: a.focus ? ui.focusTick + 1 : ui.focusTick, focusWhere: a.focus ? "selection" : ui.focusWhere };
    }
    case "move": {
      const s = moveSelection(ui, a.delta);
      return { ...s, focusTick: ui.focusTick + 1, focusWhere: "selection" };
    }
    case "toggle":
      // Switching views never changes the selection.
      return { ...ui, ...toggleView(ui), focusWhere: null };
    case "resolve": {
      const s = resolveItem(ui, ui.selected, a.outcome);
      if (s === ui) return ui;
      return { ...s, focusTick: ui.focusTick + 1, focusWhere: "receipt" };
    }
    case "rerun":
      return { ...rerunQueue(), focusTick: ui.focusTick + 1, focusWhere: "selection" };
  }
}

const spotOf = (el: Element | null): FocusSpot | null =>
  el instanceof HTMLElement
    ? {
        tag: el.tagName.toLowerCase(),
        isApprove: el.hasAttribute("data-approve"),
        isDeny: el.hasAttribute("data-deny"),
        isHold: el.hasAttribute("data-hold"),
        inDetail: !!el.closest("[data-detail]"),
        editable: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable,
      }
    : null;

export function DecisionInbox() {
  const [ui, dispatch] = useReducer(reducer, undefined, () => ({ ...initialState(), focusTick: 0, focusWhere: "selection" as const }));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const uiRef = useRef(ui);
  uiRef.current = ui;

  const selected = ui.items[ui.selected];
  const run = runOf(selected);
  const pending = isActionable(selected);
  const diff = diffOf(run);
  const pendingCount = ui.items.filter(isActionable).length;

  // Focus: on load and on every selection change, land on the item heading (or its receipt).
  // After Approve / Deny / Hold, land on the new receipt. Never on Approve.
  useEffect(() => {
    if (!ui.focusWhere) return;
    const it = uiRef.current.items[uiRef.current.selected];
    const target = ui.focusWhere === "receipt" || selectionFocusTarget(it.status) === "receipt" ? receiptRef.current : headingRef.current;
    target?.focus({ preventScroll: true });
  }, [ui.focusTick, ui.focusWhere]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = keyAction(e.key, spotOf(document.activeElement), e.metaKey || e.ctrlKey || e.altKey);
      const cur = uiRef.current;
      switch (action.type) {
        case "deny":
          if (isActionable(cur.items[cur.selected])) {
            e.preventDefault();
            dispatch({ type: "resolve", outcome: "denied" });
          }
          return;
        case "approve":
          e.preventDefault();
          dispatch({ type: "resolve", outcome: "approved" });
          return;
        case "next":
          e.preventDefault();
          dispatch({ type: "move", delta: 1 });
          return;
        case "prev":
          e.preventDefault();
          dispatch({ type: "move", delta: -1 });
          return;
        case "toggle":
          e.preventDefault();
          dispatch({ type: "toggle" });
          return;
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const act = useCallback((outcome: Outcome) => dispatch({ type: "resolve", outcome }), []);

  return (
    <div className="di mt-8" data-decision-inbox data-view={ui.view}>
      {/* Polite live region. Text is built from app state only. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-decision-live>
        {ui.announce}
      </div>

      <div className="di-bar">
        <div className="flex flex-wrap items-center gap-2">
          <span className="di-tag" data-example-label>{EXAMPLE_LABEL}</span>
          <span className="mono text-[11.5px] text-muted-strong" data-pending-count>
            {pendingCount} pending · {ui.resolvedCount} resolved
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="di-seg" role="group" aria-label="Decision view">
            <button type="button" className="di-seg-btn" aria-pressed={ui.view === "visual"} data-view-visual onClick={() => ui.view !== "visual" && dispatch({ type: "toggle" })}>
              Visual recap
            </button>
            <button type="button" className="di-seg-btn" aria-pressed={ui.view === "trace"} data-view-trace onClick={() => ui.view !== "trace" && dispatch({ type: "toggle" })}>
              Raw trace <kbd className="mono">T</kbd>
            </button>
          </div>
          <button type="button" className="di-btn" data-rerun onClick={() => dispatch({ type: "rerun" })}>
            Re-run example queue
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <nav aria-label="Inbox items">
          <ul className="di-list" role="list">
            {ui.items.map((it, i) => {
              const r = runOf(it);
              const sel = i === ui.selected;
              const parts = receiptParts(r, it.status);
              return (
                <li key={it.runId}>
                  <button
                    type="button"
                    className="di-item"
                    data-inbox-item
                    data-run={it.runId}
                    data-status={it.status}
                    aria-current={sel ? "true" : undefined}
                    onClick={() => dispatch({ type: "select", index: i, focus: true })}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">{r.agent}</span>
                      <span className="mono text-[10.5px] text-muted" data-example-label>{EXAMPLE_LABEL}</span>
                    </span>
                    <span className="mt-1 block text-[14px] text-foreground">{r.run}</span>
                    {isActionable(it) ? (
                      <span className="mt-1 block text-[12px] text-muted-strong">Pending · {r.risk} risk</span>
                    ) : (
                      <span className="di-item-receipt mono mt-1 block" data-outcome={it.status} data-list-receipt>
                        <span>{parts.head} · {parts.note}</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-strong">
            <kbd className="mono">J</kbd>/<kbd className="mono">K</kbd> or arrows move · <kbd className="mono">T</kbd> toggles the raw trace ·{" "}
            <kbd className="mono">Esc</kbd> denies · <kbd className="mono">Enter</kbd> approves only while focus is on Approve.
          </p>
        </nav>

        <section className="di-detail" data-detail aria-label="Selected decision" data-status={selected.status} data-run={selected.runId}>
          {pending ? (
            <article className="di-card" data-approval-card data-decision-id={selected.runId}>
              <header className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 ref={headingRef} tabIndex={-1} className="di-heading text-[16px] font-medium text-foreground" data-item-heading>
                  {run.run}
                </h2>
                <span className="flex flex-wrap gap-1.5">
                  <span className="di-tag" data-example-label>{EXAMPLE_LABEL}</span>
                  <span className="di-tag" data-risk>{run.risk} risk</span>
                </span>
              </header>
              <p className="mt-1 text-[12.5px] text-muted-strong">
                <span className="text-foreground">{run.agent}</span> · {run.action}
              </p>
              <p className="mt-0.5 text-[12px] text-muted-strong">Scope: {run.scope}. Nothing is applied until you approve.</p>

              {ui.view === "visual" ? (
                <div className="mt-4" data-visual-recap>
                  <p className="label-grid">Before → after</p>
                  <ul className="mt-2 flex flex-col gap-1.5" aria-label="Proposed changes" data-diff>
                    {diff.map((d) => (
                      <li key={d.field} className="di-diff" data-diff-field={d.field}>
                        <span className="mono text-[12px] text-foreground">{d.label}</span>
                        <span className="di-diff-vals text-[12.5px]">
                          <span className="text-muted-strong" data-before>{d.before}</span>
                          <span aria-hidden className="text-muted-strong"> → </span>
                          <span className="sr-only">to</span>
                          <span className="text-foreground" data-after>{d.after}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ReadOnlyTrace run={run} />
              )}

              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                <button type="button" className="di-check" data-approve onClick={() => act("approved")}>
                  Approve <kbd className="mono">Enter</kbd>
                </button>
                <button type="button" className="di-btn" data-deny onClick={() => act("denied")}>
                  Deny <kbd className="mono">Esc</kbd>
                </button>
                <button type="button" className="di-btn" data-hold onClick={() => act("held")}>
                  Hold
                </button>
              </div>
            </article>
          ) : (
            <div className="flex flex-col gap-4" data-resolved-detail data-view={ui.view}>
              <ResolvedReceipt
                key={selected.runId + "-" + selected.seq}
                receiptRef={receiptRef}
                runId={selected.runId}
                status={selected.status}
                seq={selected.seq}
              />
              {/* Auditing: the same read-only raw trace, shown under the final receipt when Raw trace is active. No actions. */}
              {showResolvedTrace(selected.status, ui.view) && <ReadOnlyTrace run={run} underReceipt />}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Read-only raw CLI/JSON tool-call trace. Text only: no inputs, no buttons, nothing to submit. */
function ReadOnlyTrace({ run, underReceipt = false }: { run: ExampleRun; underReceipt?: boolean }) {
  return (
    <div
      className={underReceipt ? "di-receipt-trace" : "mt-4"}
      data-raw-trace
      data-trace-for={run.id}
      data-under-receipt={underReceipt ? "" : undefined}
    >
      <p className="label-grid">Raw tool-call trace · read-only{underReceipt ? " · recorded call behind this receipt" : ""}</p>
      <pre className="di-trace mono mt-2" tabIndex={0} aria-label={"Raw tool-call trace for " + run.run} data-trace-text>
        {rawTrace(run)}
      </pre>
    </div>
  );
}

/** A resolved decision: final, read-only, built from app state. No buttons, nothing to expand, cannot be re-acted on. */
function ResolvedReceipt({
  receiptRef,
  runId,
  status,
  seq,
}: {
  receiptRef: React.RefObject<HTMLDivElement | null>;
  runId: string;
  status: InboxState["items"][number]["status"];
  seq: number | null;
}) {
  const run = runOf({ runId });
  const parts = receiptParts(run, status);
  return (
    <div
      ref={receiptRef}
      tabIndex={-1}
      className="di-receipt"
      data-receipt
      data-outcome={status}
      data-decision-id={runId}
      role="group"
      aria-label={run.run + " receipt"}
    >
      <p className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">
        Receipt #{seq} · {run.agent} · {EXAMPLE_LABEL}
      </p>
      <h2 className="mt-1 text-[16px] font-medium text-foreground">{run.run}</h2>
      <p className="di-receipt-line mono mt-3" data-receipt-line>
        <span className="di-receipt-head" data-receipt-head>{parts.head}</span>
        {parts.note && <> · <span className="di-receipt-note">{parts.note}</span></>}
        {" · "}
        <span className="di-receipt-values" data-receipt-values data-struck={parts.struck ? "" : undefined}>
          {parts.values}
        </span>
      </p>
      <p className="mt-3 text-[12px] text-muted-strong">Final. This receipt is read-only and cannot be changed. Use “Re-run example queue” to start the demo again.</p>
      <span className="sr-only">{receiptText(run, status)}</span>
    </div>
  );
}
