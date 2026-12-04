"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { SteerTimeline, type TimelineMessage, type TimelineStep } from "@/app/_components/labs/steer-timeline";
import { LIMITS, isProviderError, missedReason, runBadgeText, type ApiError, type DeliveryVia, type MessageKind, type StepPhase, type SteerEvent } from "@/lib/labs/steer/protocol";

type Block =
  | { kind: "section"; index: number; step: number; title: string; points: string[]; done: boolean; stale?: boolean; revising?: boolean; revised?: boolean }
  | { kind: "text"; step: number; text: string }
  | { kind: "assumptions"; step: number; items: string[] }
  | { kind: "marker"; id: string }
  | { kind: "missed"; id: string };

type Status = "idle" | "starting" | "running" | "done" | "error" | "capped";

type State = {
  status: Status;
  runId: string | null;
  step: number;
  blocks: Block[];
  messages: TimelineMessage[];
  phases: Partial<Record<number, StepPhase>>;
  error: string | null;
  retryAfter: number | null;
  remainingToday: number | null;
  retries: number;
  model: string | null;
  served: string | null;
};

type Action =
  | { type: "start"; runId: string }
  | { type: "event"; e: SteerEvent }
  | { type: "fail"; message: string }
  | { type: "capped"; message: string; retryAfter: number }
  | { type: "ended" }
  | { type: "send"; m: TimelineMessage }
  | { type: "refused"; id: string; note: string }
  | { type: "remaining"; n: number }
  | { type: "via"; id: string; via: DeliveryVia }
  | { type: "reset" };

const initial: State = {
  status: "idle",
  runId: null,
  step: -1,
  blocks: [],
  messages: [],
  phases: {},
  error: null,
  retryAfter: null,
  remainingToday: null,
  retries: 0,
  model: null,
  served: null,
};

const patchMsg = (ms: TimelineMessage[], id: string, p: Partial<TimelineMessage>) =>
  ms.map((m) => (m.id === id ? { ...m, ...p } : m));

function onEvent(s: State, e: SteerEvent): State {
  switch (e.t) {
    case "run":
      return { ...s, status: "running", remainingToday: e.remainingToday, model: e.model };
    case "step":
      return { ...s, step: Math.max(s.step, e.step), phases: e.phase ? { ...s.phases, [e.step]: e.phase } : s.phases };
    case "section": {
      if (e.discarded) {
        return { ...s, blocks: s.blocks.filter((b) => !(b.kind === "section" && b.index === e.index && !b.revised)) };
      }
      const i = s.blocks.findIndex((b) => b.kind === "section" && b.index === e.index);
      const prev = i >= 0 && s.blocks[i]!.kind === "section" ? s.blocks[i] : null;
      const prevSec = prev && prev.kind === "section" ? prev : null;
      const block: Block = {
        kind: "section",
        index: e.index,
        step: e.revised ? (prevSec?.step ?? e.step) : e.step,
        title: e.title || prevSec?.title || "",
        points: e.points.length ? e.points : prevSec?.points ?? [],
        done: e.done,
        stale: e.revised && e.done ? false : e.revised ? false : (prevSec?.stale ?? false),
        revising: !!(e.revised && !e.done),
        revised: !!(e.revised && e.done) || (!e.revised && (prevSec?.revised ?? false)),
      };
      if (i < 0) return { ...s, blocks: [...s.blocks, block] };
      const blocks = s.blocks.slice();
      blocks[i] = block;
      return { ...s, blocks };
    }
    case "stale":
      return {
        ...s,
        blocks: s.blocks.map((b) =>
          b.kind === "section" && b.index <= e.upToIndex && !b.revised ? { ...b, stale: true } : b,
        ),
      };
    case "revising":
      return {
        ...s,
        blocks: s.blocks.map((b) =>
          b.kind === "section" && e.indices.includes(b.index) ? { ...b, revising: true } : b,
        ),
      };
    case "assumptions": {
      const items = e.items.map((x) => x.trim()).filter(Boolean);
      const blocks = s.blocks.filter((b) => b.kind !== "assumptions");
      return { ...s, blocks: [...blocks, { kind: "assumptions", step: e.step, items }] };
    }
    case "text": {
      const last = s.blocks.at(-1);
      if (last?.kind === "text" && last.step === e.step) {
        return { ...s, blocks: [...s.blocks.slice(0, -1), { ...last, text: last.text + e.delta }] };
      }
      return { ...s, blocks: [...s.blocks, { kind: "text", step: e.step, text: e.delta }] };
    }
    case "received":
      return { ...s, messages: patchMsg(s.messages, e.id, { status: "waiting", sentStep: e.step, via: e.via }) };
    case "landed": {
      const already = s.blocks.some((b) => b.kind === "marker" && b.id === e.id);
      return {
        ...s,
        messages: patchMsg(s.messages, e.id, { status: "landed", landedStep: e.step, via: e.via }),
        blocks: already ? s.blocks : [...s.blocks, { kind: "marker", id: e.id }],
      };
    }
    case "missed":
      return {
        ...s,
        messages: patchMsg(s.messages, e.id, { status: "missed", note: missedReason(e.reason), via: e.via }),
        blocks: s.blocks.some((b) => b.kind === "missed" && b.id === e.id) ? s.blocks : [...s.blocks, { kind: "missed", id: e.id }],
      };
    case "served":
      return { ...s, served: e.model };
    case "done":
      return { ...s, status: "done", retries: e.retries ?? s.retries, served: e.model ?? s.served };
    case "error":
      return { ...s, status: "error", error: e.message };
  }
}

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "start":
      return { ...initial, status: "starting", runId: a.runId, remainingToday: s.remainingToday, retries: 0 };
    case "event":
      return onEvent(s, a.e);
    case "fail":
      return { ...s, status: "error", error: a.message };
    case "capped":
      return { ...s, status: "capped", error: a.message, retryAfter: a.retryAfter, remainingToday: 0 };
    case "ended":
      if (s.status === "done" || s.status === "error" || s.status === "capped" || s.status === "idle") return s;
      // A dropped stream is never a successful finish, even if wrap-up had started.
      return s.status === "running" || s.status === "starting"
        ? { ...s, status: "error", error: "The connection dropped before the run finished. Try again." }
        : s;
    case "send":
      return { ...s, messages: [...s.messages, a.m] };
    case "refused":
      return { ...s, messages: patchMsg(s.messages, a.id, { status: "refused", note: a.note }) };
    case "remaining":
      return { ...s, remainingToday: a.n };
    case "via":
      return { ...s, messages: patchMsg(s.messages, a.id, { via: a.via }) };
    case "reset":
      return { ...initial, remainingToday: s.remainingToday };
  }
}

const BRIEFS = [
  "Draft a 5-section client proposal outline for a boutique coffee roaster moving to online subscriptions.",
  "Draft a 5-section proposal outline for a regional gym chain that wants a member app.",
  "Draft a 5-section proposal outline for an architecture studio relaunching its portfolio site.",
];
const STEERS = ["Make it for a Shopify plant shop instead.", "Cut every section to two bullets.", "Add a hard launch date: March 1."];
const QUEUES = ["Then write a three-line intro email to the client.", "Then list the three biggest risks."];

const rid = () => crypto.randomUUID().replace(/-/g, "");
const affinity = (runId: string) => ({ "x-vercel-affinity-id": `labs-steer-${runId}` });

function hoursUntil(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.max(1, Math.round((seconds % 3600) / 60));
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}


async function consumeSteerStream(
  res: Response,
  ctrl: AbortController,
  dispatch: (a: Action) => void,
  setAnnounce: (msg: string) => void,
  onFinish: "ended" | "none" = "ended",
) {
  if (!res.body) {
    if (onFinish === "ended" && !ctrl.signal.aborted) dispatch({ type: "ended" });
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  try {
    const take = (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const e = JSON.parse(line) as SteerEvent;
          dispatch({ type: "event", e });
          if (e.t === "landed") {
            setAnnounce(
              e.kind === "steer" ? `Steer landed before step ${e.step + 1}.` : `Queued follow-up started at step ${e.step + 1}.`,
            );
          }
          if (e.t === "missed") setAnnounce(e.kind === "steer" ? "That steer was missed." : "That queued follow-up was missed.");
          if (e.t === "stale") setAnnounce("Earlier sections were written before the steer.");
          if (e.t === "revising") setAnnounce("Updating earlier sections to match the steer.");
          if (e.t === "done") setAnnounce("The run finished.");
          if (e.t === "error") setAnnounce(e.message);
        } catch {
          /* skip a malformed line */
        }
      }
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (value) take(value);
      if (done) {
        const rest = buf.trim();
        if (rest) take(rest + "\n");
        break;
      }
    }
  } catch {
    /* stream cut; handled by `ended` */
  }
  if (onFinish === "ended" && !ctrl.signal.aborted) dispatch({ type: "ended" });
}

export function SteerRun() {
  const [s, dispatch] = useReducer(reducer, initial);
  const [brief, setBrief] = useState(BRIEFS[0]);
  const [draft, setDraft] = useState("");
  const [announce, setAnnounce] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const draftRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/labs/steer", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { remainingToday?: number } | null) => {
        if (live && typeof d?.remainingToday === "number") dispatch({ type: "remaining", n: d.remainingToday });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      abortRef.current?.abort();
    };
  }, []);

  const start = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const runId = rid();
    seqRef.current = 0;
    dispatch({ type: "start", runId });
    setAnnounce("Starting the run.");
    let res: Response;
    try {
      res = await fetch("/api/labs/steer", {
        method: "POST",
        headers: { "content-type": "application/json", ...affinity(runId) },
        body: JSON.stringify({ action: "start", runId, brief }),
        signal: ctrl.signal,
      });
    } catch {
      if (!ctrl.signal.aborted) dispatch({ type: "fail", message: "We couldn't reach the agent. Check your connection and try again." });
      return;
    }
    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => null)) as ApiError | null;
      if (res.status === 429) {
        dispatch({
          type: "capped",
          message: body?.message ?? "Today's demo runs are used up.",
          retryAfter: Number(res.headers.get("retry-after")) || 3600,
        });
      } else {
        dispatch({ type: "fail", message: body?.message ?? "The agent couldn't start. Try again in a moment." });
      }
      return;
    }
    await consumeSteerStream(res, ctrl, dispatch, setAnnounce);
  }, [brief]);

  const stop = () => {
    abortRef.current?.abort();
    dispatch({ type: "fail", message: "You stopped the run." });
  };

  const used = (k: MessageKind) => s.messages.filter((m) => m.kind === k && m.status !== "refused").length;
  const left = { steer: LIMITS.steersPerRun - used("steer"), queue: LIMITS.queuedPerRun - used("queue") };
  const running = s.status === "running";

  const send = async (kind: MessageKind, raw?: string) => {
    const text = (raw ?? draft).replace(/\s+/g, " ").trim();
    if (!s.runId || !running || text.length < LIMITS.messageMin || left[kind] <= 0) return;
    const id = `m-${rid().slice(0, 16)}`;
    const seq = ++seqRef.current;
    dispatch({ type: "send", m: { id, kind, text, status: "sending" } });
    if (!raw) setDraft("");
    setAnnounce(kind === "steer" ? "Steer sent. It lands at the next step." : "Follow-up queued for after this section.");
    try {
      const res = await fetch("/api/labs/steer", {
        method: "POST",
        headers: { "content-type": "application/json", ...affinity(s.runId) },
        body: JSON.stringify({ action: "message", runId: s.runId, id, seq, kind, text }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiError | null;
        dispatch({ type: "refused", id, note: body?.message ?? "The run didn't take that message." });
      } else {
        const body = (await res.json().catch(() => null)) as { via?: DeliveryVia } | null;
        if (body?.via) dispatch({ type: "via", id, via: body.via });
      }
    } catch {
      dispatch({ type: "refused", id, note: "Couldn't reach the run." });
    }
    draftRef.current?.focus();
  };

  const updateEarlier = async () => {
    if (!s.runId) return;
    const stale = s.blocks.filter((b): b is Extract<Block, { kind: "section" }> => b.kind === "section" && !!b.stale);
    if (stale.length === 0) return;
    const lastSteer = [...s.messages].reverse().find((m) => m.kind === "steer" && m.status === "landed");
    setAnnounce("Updating earlier sections to match the steer.");
    const ctrl = abortRef.current ?? new AbortController();
    try {
      const res = await fetch("/api/labs/steer", {
        method: "POST",
        headers: { "content-type": "application/json", ...affinity(s.runId) },
        body: JSON.stringify({
          action: "revise",
          runId: s.runId,
          brief,
          steer: lastSteer?.text ?? "",
          sections: stale.map((b) => ({ index: b.index, title: b.title, points: b.points })),
        }),
        signal: ctrl.signal,
      });
      if (res.status === 202) return;
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as ApiError | null;
        if (res.status === 429) {
          dispatch({
            type: "capped",
            message: body?.message ?? "Today's demo runs are used up.",
            retryAfter: Number(res.headers.get("retry-after")) || 3600,
          });
        } else {
          dispatch({ type: "fail", message: body?.message ?? "Couldn't update the earlier sections. Try again." });
        }
        return;
      }
      await consumeSteerStream(res, ctrl, dispatch, setAnnounce, "none");
    } catch {
      if (!ctrl.signal.aborted) dispatch({ type: "fail", message: "Couldn't update the earlier sections. Try again." });
    }
  };

  const steps: TimelineStep[] = [];
  const phaseLabel: Record<StepPhase, string> = {
    section: "Section",
    revise: "Update",
    followup: "Follow-up",
    assumptions: "Assumptions",
    wrapup: "Wrap-up",
  };
  for (let i = 0; i <= s.step; i++) {
    const phase = s.phases[i];
    const section = s.blocks.find((b) => b.kind === "section" && b.step === i && b.title.trim());
    const hasPin = s.messages.some((m) => m.landedStep === i || m.sentStep === i);
    const label =
      phase === "section" && section?.kind === "section"
        ? section.title
        : phase && phase !== "section"
          ? phaseLabel[phase]
          : section?.kind === "section"
            ? section.title
            : s.messages.some((m) => m.kind === "queue" && m.landedStep === i)
              ? "Follow-up"
              : s.blocks.some((b) => b.kind === "assumptions" && b.step === i)
                ? "Assumptions"
                : "";
    // Hide leftover empty "Section" rows from discarded or incomplete writes,
    // unless a pin needs the row.
    if (!label && !hasPin) continue;
    steps.push({ step: i, label: label || "", state: i === s.step && running ? "active" : "done" });
  }

  const msgById = new Map(s.messages.map((m) => [m.id, m]));
  const started = s.status !== "idle";

  return (
    <main className="steer-lab">
      <header className="steer-hero">
        <p className="steer-eyebrow">MSTRMND Labs · Preview</p>
        <h1 className="steer-title">Redirect the agent while it works.</h1>
        <p className="steer-lede">
          Start a proposal outline, then steer it mid-run or queue a follow-up. The run changes course without starting
          over, and the timeline marks where each message landed.
        </p>
      </header>

      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      {!started || s.status === "capped" ? (
        <section className="steer-panel steer-brief" aria-labelledby="steer-brief-label">
          {s.status === "capped" ? (
            <div className="steer-state" role="alert">
              <p className="steer-state-title">That&apos;s today&apos;s demo runs.</p>
              <p className="steer-state-body">
                {s.error} Try again in {hoursUntil(s.retryAfter ?? 3600)}.
              </p>
            </div>
          ) : null}
          <label id="steer-brief-label" htmlFor="steer-brief" className="steer-label">
            What should the agent draft?
          </label>
          <textarea
            id="steer-brief"
            className="steer-input steer-textarea"
            value={brief}
            maxLength={LIMITS.briefMax}
            rows={3}
            onChange={(e) => setBrief(e.target.value)}
          />
          <div className="steer-chips" role="group" aria-label="Example briefs">
            {BRIEFS.map((b) => (
              <button key={b} type="button" className="steer-chip" aria-pressed={brief === b} onClick={() => setBrief(b)}>
                {b.replace(/^Draft a 5-section (client )?proposal outline for /, "").replace(/\.$/, "")}
              </button>
            ))}
          </div>
          <div className="steer-row">
            <button
              type="button"
              className="steer-btn steer-btn-primary"
              onClick={start}
              disabled={s.status === "capped" || brief.trim().length < LIMITS.briefMin}
            >
              Start the run
            </button>
            <p className="steer-meta">
              {s.remainingToday === null ? "Free preview, capped daily." : `${s.remainingToday} runs left today on this preview.`}
            </p>
          </div>
          <ol className="steer-how">
            <li>
              <span className="steer-how-n">1</span> The agent writes five sections, one step at a time.
            </li>
            <li>
              <span className="steer-how-n">2</span> <strong>Steer</strong> changes everything it hasn&apos;t written yet, from the next step.
            </li>
            <li>
              <span className="steer-how-n">3</span> <strong>Queue</strong> a follow-up and it runs once the current section is done.
            </li>
          </ol>
        </section>
      ) : (
        <div className="steer-grid">
          <section className="steer-panel steer-output" aria-labelledby="steer-output-title">
            <div className="steer-output-head">
              <h2 id="steer-output-title" className="steer-h2">
                Proposal outline
              </h2>
              <span
                className="steer-badge"
                data-status={
                  runBadgeText(s.status, s.error) === "Ran out of time"
                    ? "timeout"
                    : runBadgeText(s.status, s.error) === "Provider error"
                      ? "provider-error"
                      : s.status
                }
                data-retries={s.retries}
                data-model={s.served ?? ""}
                data-requested={s.model ?? ""}
              >
                {runBadgeText(s.status, s.error)}
              </span>
            </div>

            <div className="steer-feed" role="log" aria-live="off" aria-busy={running || s.status === "starting"}>
              {s.blocks.length === 0 && (s.status === "starting" || running) ? (
                <div className="steer-skeleton" aria-label="The agent is reading the brief">
                  <span />
                  <span />
                  <span />
                  <p className="steer-meta">The agent is reading the brief…</p>
                </div>
              ) : null}
              {s.blocks.map((b) => {
                if (b.kind === "marker") {
                  const m = msgById.get(b.id);
                  if (!m) return null;
                  return (
                    <div key={`mk-${b.id}`} className="steer-marker" data-kind={m.kind}>
                      <span className="steer-marker-label">{m.kind === "steer" ? "Steer landed here" : "Queued follow-up starts here"}</span>
                      <span className="steer-marker-text">“{m.text}”</span>
                    </div>
                  );
                }
                if (b.kind === "section") {
                  const tag = b.revising ? "Updating to match the steer" : b.revised ? "Updated to match the steer" : b.stale ? "Written before steer" : null;
                  return (
                    <article
                      key={`s-${b.index}`}
                      className="steer-section"
                      data-done={b.done}
                      data-stale={b.stale ? "true" : undefined}
                      data-revised={b.revised ? "true" : undefined}
                      data-revising={b.revising ? "true" : undefined}
                    >
                      <p className="steer-section-n">{String(b.index + 1).padStart(2, "0")}</p>
                      <div>
                        <h3 className="steer-section-title">{b.title || "\u00a0"}</h3>
                        <ul className="steer-points">
                          {b.points.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                        {tag ? <p className="steer-section-tag">{tag}</p> : null}
                      </div>
                    </article>
                  );
                }
                if (b.kind === "missed") {
                  const m = msgById.get(b.id);
                  return (
                    <div key={`miss-${b.id}`} className="steer-missed" role="status">
                      <p className="steer-missed-label">{m?.kind === "queue" ? "Queued follow-up missed" : "Steer missed"}</p>
                      <p className="steer-missed-body">
                        {m ? `“${m.text}” — ${m.note ?? "The run didn't pick this up."}` : "The run didn't pick this up."}
                      </p>
                    </div>
                  );
                }
                if (b.kind === "assumptions") {
                  return (
                    <section key={`ass-${b.step}`} className="steer-assumptions">
                      <h3 className="steer-assumptions-title">Assumptions</h3>
                      <ul>
                        {b.items.length === 0 ? (
                          <li>None.</li>
                        ) : (
                          b.items.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))
                        )}
                      </ul>
                    </section>
                  );
                }
                if (b.kind === "text") {
                  return (
                    <p key={`t-${b.step}`} className="steer-text">
                      {b.text}
                    </p>
                  );
                }
                return null;
              })}
            </div>

            {s.status === "error" ? (
              <div className="steer-state" role="alert" data-kind={isProviderError(s.error) ? "provider-error" : "error"}>
                <p className="steer-state-title">{isProviderError(s.error) ? "Provider error, try again." : "The run stopped."}</p>
                <p className="steer-state-body">
                  {isProviderError(s.error)
                    ? "The sections already written are still here. The run did not finish."
                    : s.error}
                </p>
                {isProviderError(s.error) ? (
                  <button
                    type="button"
                    className="steer-btn steer-btn-primary steer-retry"
                    onClick={start}
                    disabled={s.remainingToday === 0}
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}

            {(() => {
              const stale = s.blocks.filter((b): b is Extract<Block, { kind: "section" }> => b.kind === "section" && !!b.stale);
              const revising = s.blocks.some((b) => b.kind === "section" && b.revising);
              if (stale.length === 0 && !revising) return null;
              const n = stale.length || s.blocks.filter((b) => b.kind === "section" && b.revising).length;
              return (
                <div className="steer-revise-bar">
                  <p>
                    {revising
                      ? "Updating earlier sections so they match the steer."
                      : n === 1
                        ? "1 section was written before the steer."
                        : `${n} sections were written before the steer.`}
                  </p>
                  <button
                    type="button"
                    className="steer-btn steer-btn-primary"
                    onClick={() => void updateEarlier()}
                    disabled={revising || stale.length === 0}
                  >
                    Update earlier sections
                  </button>
                </div>
              );
            })()}

            {running || s.status === "starting" ? (
              <form
                className="steer-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send("steer");
                }}
              >
                <label htmlFor="steer-draft" className="steer-label">
                  Redirect the run
                </label>
                <div className="steer-row">
                  <input
                    id="steer-draft"
                    ref={draftRef}
                    className="steer-input"
                    value={draft}
                    maxLength={LIMITS.messageMax}
                    placeholder="e.g. Make it for a Shopify plant shop"
                    autoComplete="off"
                    onChange={(e) => setDraft(e.target.value)}
                    disabled={!running}
                  />
                  <button type="submit" className="steer-btn steer-btn-primary" disabled={!running || left.steer <= 0 || draft.trim().length < LIMITS.messageMin}>
                    Steer now
                  </button>
                  <button
                    type="button"
                    className="steer-btn"
                    onClick={() => void send("queue")}
                    disabled={!running || left.queue <= 0 || draft.trim().length < LIMITS.messageMin}
                  >
                    Queue next
                  </button>
                </div>
                <div className="steer-chips" role="group" aria-label="Quick messages">
                  {STEERS.map((t) => (
                    <button key={t} type="button" className="steer-chip" disabled={!running || left.steer <= 0} onClick={() => void send("steer", t)}>
                      Steer: {t}
                    </button>
                  ))}
                  {QUEUES.map((t) => (
                    <button key={t} type="button" className="steer-chip" disabled={!running || left.queue <= 0} onClick={() => void send("queue", t)}>
                      Queue: {t}
                    </button>
                  ))}
                </div>
                <div className="steer-row steer-row-between">
                  <p className="steer-meta">
                    {left.steer} {left.steer === 1 ? "steer" : "steers"} and {left.queue} queued {left.queue === 1 ? "follow-up" : "follow-ups"} left in this run.
                  </p>
                  <button type="button" className="steer-link" onClick={stop}>
                    Stop run
                  </button>
                </div>
              </form>
            ) : (
              <div className="steer-row steer-row-between">
                <p className="steer-meta">{s.remainingToday !== null ? `${s.remainingToday} runs left today.` : ""}</p>
                <div className="steer-row">
                  <button type="button" className="steer-btn" onClick={() => dispatch({ type: "reset" })}>
                    New brief
                  </button>
                  {isProviderError(s.error) ? null : (
                    <button type="button" className="steer-btn steer-btn-primary" onClick={start} disabled={s.remainingToday === 0}>
                      Run it again
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <aside className="steer-panel steer-side">
            <SteerTimeline steps={steps} messages={s.messages} running={running} />
          </aside>
        </div>
      )}
    </main>
  );
}
