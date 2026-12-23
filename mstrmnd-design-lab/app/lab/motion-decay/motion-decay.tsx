"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Knob } from "@/app/_components/controls";
import type { ControlSpec } from "@/lib/controls";
import { CUTOFF_VISITS, INITIAL_MS, formatCurve } from "@/lib/lab/motion-decay";
import { useDecayMotion } from "@/lib/lab/use-decay-motion";

type NumberSpec = Extract<ControlSpec, { type: "number" }>;

const INITIAL_SPEC: NumberSpec = { type: "number", key: "initialMs", label: "Starting duration", min: INITIAL_MS.min, max: INITIAL_MS.max, step: INITIAL_MS.step, value: INITIAL_MS.default, unit: "ms" };
const CUTOFF_SPEC: NumberSpec = { type: "number", key: "cutoffVisits", label: "Cutoff visits (N)", min: CUTOFF_VISITS.min, max: CUTOFF_VISITS.max, step: CUTOFF_VISITS.step, value: CUTOFF_VISITS.default };

export const DECAY_KEY = "lab-motion-decay";

export function MotionDecayLab() {
  const [initialMs, setInitialMs] = useState<number>(INITIAL_MS.default);
  const [cutoff, setCutoff] = useState<number>(CUTOFF_VISITS.default);
  const decay = useDecayMotion(DECAY_KEY, { initialMs, cutoffVisits: cutoff });
  const panelRef = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState<{ visit: number; durationMs: number; measuredMs: number | null } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [replayId, setReplayId] = useState(0);

  /** Replay the entrance with a CSS transition of exactly durationMs. Uses one rAF pair only while replaying. */
  const play = useCallback((durationMs: number, onDone: (measured: number) => void) => {
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = "none";
    el.dataset.phase = "from";
    void el.offsetWidth; // commit the start state
    const measured = durationMs;
    if (durationMs <= 0) {
      el.style.transition = "none";
      el.dataset.phase = "to";
      el.dataset.playing = "";
      onDone(0);
      return;
    }
    el.dataset.playing = "true";
    requestAnimationFrame(() => {
      el.style.transition = "opacity " + durationMs + "ms cubic-bezier(0.2, 0.7, 0.2, 1), transform " + durationMs + "ms cubic-bezier(0.2, 0.7, 0.2, 1)";
      el.dataset.phase = "to";
      const done = (e: TransitionEvent) => {
        if (e.target !== el || e.propertyName !== "transform") return;
        el.removeEventListener("transitionend", done);
        el.dataset.playing = "";
      };
      el.addEventListener("transitionend", done);
    });
    onDone(measured);
  }, []);

  const simulate = () => {
    const r = decay.visit();
    setReplayId((n) => n + 1);
    play(r.durationMs, (m) => setLast({ visit: r.visit, durationMs: r.durationMs, measuredMs: m }));
    setAnnounce("Visit " + r.visit + ": entrance " + (r.durationMs === 0 ? "0ms, instant" : r.durationMs + "ms") + ".");
  };

  const reset = () => {
    decay.reset();
    setLast(null);
    const el = panelRef.current;
    if (el) {
      el.style.transition = "none";
      el.dataset.phase = "to";
      el.dataset.playing = "";
    }
    setAnnounce("Visits reset to 0. Next visit plays " + (decay.reducedMotion ? "0ms, instant" : initialMs + "ms") + ".");
  };

  // Knob changes update the curve; they do not animate anything.
  useEffect(() => {
    setLast(null);
  }, [initialMs, cutoff]);

  const instant = decay.reducedMotion;
  const n = decay.options.cutoffVisits;

  return (
    <div className="md mt-8" data-motion-decay data-reduced={instant ? "" : undefined}>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-decay-live>
        {announce}
      </div>

      {instant && (
        <p className="md-note" data-reduced-note>
          Reduced motion is active: every entrance is 0ms (instant), from visit 1.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <section className="md-panel" aria-labelledby="md-knobs-title">
          <h2 id="md-knobs-title" className="label-grid">Decay settings</h2>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="md-knob" data-decay-knob="initialMs">
              <Knob id="md-initial" spec={INITIAL_SPEC} value={initialMs} onChange={setInitialMs} tone="chrome" size={60} />
              <label htmlFor="md-initial" className="mt-2 text-[12px] text-foreground">Starting duration</label>
              <output htmlFor="md-initial" className="mono tabular text-[11.5px] text-muted-strong" data-initial-out>{initialMs}ms</output>
            </div>
            <div className="md-knob" data-decay-knob="cutoffVisits">
              <Knob id="md-cutoff" spec={CUTOFF_SPEC} value={cutoff} onChange={setCutoff} tone="obsidian" size={60} />
              <label htmlFor="md-cutoff" className="mt-2 text-[12px] text-foreground">Cutoff visits (N)</label>
              <output htmlFor="md-cutoff" className="mono tabular text-[11.5px] text-muted-strong" data-cutoff-out>{cutoff}</output>
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-strong">Drag a knob, or focus it and use the arrow keys. Double-click restores its default.</p>

          <dl className="md-readout mono mt-5" data-readout>
            <div>
              <dt>Visits</dt>
              <dd data-visit-count>{decay.visits}</dd>
            </div>
            <div>
              <dt>Next entrance</dt>
              <dd data-next-duration>{decay.nextDurationMs === 0 ? "0ms (instant)" : decay.nextDurationMs + "ms"}</dd>
            </div>
            <div>
              <dt>Last played</dt>
              <dd data-last-played>{last ? "visit " + last.visit + " · " + (last.durationMs === 0 ? "0ms (instant)" : last.durationMs + "ms") : "none"}</dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="md-btn" data-primary data-simulate onClick={simulate}>Simulate visit</button>
            <button type="button" className="md-btn" data-reset onClick={reset}>Reset visits</button>
          </div>
        </section>

        <section className="md-stage-wrap" aria-labelledby="md-stage-title">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="md-stage-title" className="label-grid">Panel entrance</h2>
            <span className="mono text-[11px] text-muted-strong">visit {decay.visits} of N = {n}</span>
          </div>
          <div className="md-stage">
            <div
              ref={panelRef}
              className="md-card"
              data-decay-panel
              data-phase="to"
              data-playing=""
              data-replay={replayId}
              data-duration-ms={last ? last.durationMs : decay.nextDurationMs}
            >
              <p className="mono text-[11px] uppercase tracking-[0.14em] text-muted-strong">Decision queue</p>
              <p className="mt-1 text-[16px] font-medium text-foreground">Three items are waiting for you.</p>
              <ul className="mt-3 grid gap-1.5 text-[12.5px] text-muted-strong">
                <li className="md-row">Catalog agent · product copy</li>
                <li className="md-row">Release agent · preview check</li>
                <li className="md-row">Board agent · writeback</li>
              </ul>
            </div>
          </div>

          <div className="mt-4">
            <p className="label-grid">Duration curve · visits 1 → {n}</p>
            <ol className="md-curve mono mt-2" data-curve aria-label="Duration per visit">
              {decay.curve.map((d, i) => {
                const v = i + 1;
                const state = decay.visits === 0 ? "future" : v < decay.visits ? "past" : v === decay.visits ? "current" : "future";
                return (
                  <li key={v} data-curve-visit={v} data-ms={d} data-state={state} aria-current={state === "current" ? "step" : undefined}>
                    <span className="md-curve-v">v{v}</span>
                    <span className="md-curve-bar" aria-hidden style={{ width: (decay.options.initialMs ? (d / decay.options.initialMs) * 100 : 0) + "%" }} />
                    <span>{d === 0 ? "0ms (instant)" : d + "ms"}</span>
                  </li>
                );
              })}
            </ol>
            <p className="mono mt-2 text-[11.5px] text-muted-strong" data-curve-text>{formatCurve(decay.curve)}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
