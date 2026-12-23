"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Knob } from "@/app/_components/controls/knob";
import {
  IDLE,
  KNOBS,
  REDUCED_STEP_MS,
  failRun,
  mapKnobs,
  needsFrames,
  phaseLabel,
  resetRun,
  startRun,
  statusText,
  tick,
  type RunState,
} from "@/lib/lab/mercury-progress";

const R = 104;
const C = 2 * Math.PI * R;
const CX = 130;
const HEAD_SPAN = 0.07; // fraction of the ring lit by the mercury head trail

export function MercuryProgress() {
  const [run, setRun] = useState<RunState>(IDLE);
  const [weight, setWeight] = useState<number>(KNOBS.weight.value);
  const [speed, setSpeed] = useState<number>(KNOBS.speed.value);
  const [fringe, setFringe] = useState<number>(KNOBS.fringe.value);
  const [reduced, setReduced] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [frames, setFrames] = useState(0);

  const runRef = useRef(run);
  const speedRef = useRef(speed);
  const reducedRef = useRef(reduced);
  const widgetRef = useRef<HTMLDivElement>(null);
  const commit = useCallback((next: RunState) => {
    runRef.current = next;
    setRun(next);
  }, []);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  // Reduced motion preference.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedRef.current = mq.matches;
      setReduced(mq.matches);
      // Switching into reduced motion mid-run: snap the ring to the current progress.
      if (mq.matches && runRef.current.shown !== runRef.current.target) {
        commit({ ...runRef.current, shown: runRef.current.target });
      }
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [commit]);

  // Offscreen + hidden tab gates.
  useEffect(() => {
    const el = widgetRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setOnScreen(entries[entries.length - 1].isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const sync = () => setTabVisible(document.visibilityState !== "hidden");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const active = needsFrames(run) && onScreen && tabVisible;

  // The ONLY place this page schedules requestAnimationFrame, and only while
  // a run is in progress and the widget is on screen in a visible tab.
  useEffect(() => {
    if (!active) return;
    let id = 0;
    let last = performance.now();
    let cancelled = false;
    const step = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(100, now - last);
      last = now;
      const next = tick(runRef.current, dt, speedRef.current, reducedRef.current);
      if (next !== runRef.current) commit(next);
      setFrames((f) => f + 1);
      if (needsFrames(next)) id = requestAnimationFrame(step);
    };
    if (reducedRef.current) {
      // Reduced motion: discrete jumps on a timer, never a swept animation, no rAF.
      const timer = window.setInterval(() => {
        const next = tick(runRef.current, REDUCED_STEP_MS, speedRef.current, true);
        if (next !== runRef.current) commit(next);
        if (!needsFrames(next)) window.clearInterval(timer);
      }, REDUCED_STEP_MS);
      return () => window.clearInterval(timer);
    }
    id = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [active, reduced, commit]);

  const k = mapKnobs(weight, speed, fringe);
  const pct = run.shown;
  const frac = pct / 100;
  const complete = run.phase === "complete";
  const failed = run.phase === "failed";
  const running = run.phase === "running";
  const angle = frac * 2 * Math.PI - Math.PI / 2;
  const headX = CX + R * Math.cos(angle);
  const headY = CX + R * Math.sin(angle);
  const headLen = Math.min(frac, HEAD_SPAN) * C;
  const stroke = k.strokePx;
  const showHead = running && frac > 0.005 && frac < 0.995;
  const label = phaseLabel(run);

  return (
    <main className="mp-root mx-auto max-w-6xl px-5 py-10" data-mercury-progress data-phase={run.phase} data-reduced={reduced || undefined}>
      <p className="mp-eyebrow mono">Lab · agent task progress</p>
      <div className="mp-title-row">
        <h1 className="mp-title">Mercury Progress Ring</h1>
        <span className="mp-badge mono" data-example-badge>
          Example data
        </span>
      </div>
      <p className="mp-lede">
        A determinate progress ring for long agent tasks. A scripted fixture run fills the ring clockwise with a bright mercury head, the
        center counts up, and the closed ring settles into a check. Motion runs only while the displayed progress is moving.
      </p>

      <div className="mp-grid">
        <section className="mp-stage" aria-labelledby="mp-stage-title">
          <div className="mp-stage-head">
            <h2 id="mp-stage-title" className="mp-panel-title">
              Agent task
            </h2>
            <span className="mp-phase mono" data-phase-label data-state={run.phase}>
              <span className="mp-phase-dot" aria-hidden />
              {label}
            </span>
          </div>

          <div
            ref={widgetRef}
            className="mp-widget"
            data-ring-widget
            data-phase={run.phase}
            style={{ ["--mp-fringe" as string]: String(k.fringe) }}
          >
            <div className="mp-widget-bar mono" aria-hidden>
              <span>Catalog audit</span>
              <span>Fixture run</span>
            </div>
            <div className="mp-ring-wrap">
              <svg
                className="mp-ring"
                viewBox="0 0 260 260"
                role="progressbar"
                aria-label="Agent task progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                aria-valuetext={failed ? `Stopped at ${Math.round(pct)}%` : complete ? "Complete, 100%" : `${Math.round(pct)}%`}
                data-ring
              >
                <defs>
                  <linearGradient id="mp-mercury" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#a9a9ae" />
                    <stop offset="0.5" stopColor="#e6e6ea" />
                    <stop offset="1" stopColor="#c4c4c9" />
                  </linearGradient>
                </defs>
                {/* track */}
                <circle className="mp-track" cx={CX} cy={CX} r={R} fill="none" strokeWidth={Math.max(1.5, stroke * 0.45)} />
                <circle className="mp-track-edge" cx={CX} cy={CX} r={R + stroke / 2 + 5} fill="none" strokeWidth={1} />
                <circle className="mp-track-edge" cx={CX} cy={CX} r={R - stroke / 2 - 5} fill="none" strokeWidth={1} />
                {/* progress arc */}
                {frac > 0 && (
                  <circle
                    className="mp-arc"
                    data-arc
                    cx={CX}
                    cy={CX}
                    r={R}
                    fill="none"
                    stroke={complete ? "#e9e9ed" : "url(#mp-mercury)"}
                    strokeWidth={stroke}
                    strokeLinecap="round"
                    strokeDasharray={`${frac * C} ${C}`}
                    transform={`rotate(-90 ${CX} ${CX})`}
                  />
                )}
                {/* mercury head: bright trail + hot core */}
                {showHead && (
                  <g data-head>
                    <circle
                      className="mp-head-trail"
                      cx={CX}
                      cy={CX}
                      r={R}
                      fill="none"
                      strokeWidth={stroke}
                      strokeLinecap="round"
                      strokeDasharray={`${headLen} ${C}`}
                      strokeDashoffset={-(frac * C - headLen)}
                      transform={`rotate(-90 ${CX} ${CX})`}
                    />
                    <circle className="mp-head-glow" cx={headX} cy={headY} r={stroke * 1.9} />
                    <circle className="mp-head-core" cx={headX} cy={headY} r={stroke * 0.62} />
                  </g>
                )}
                {/* completion badge + check */}
                {complete && (
                  <g data-check className="mp-check-group">
                    <circle className="mp-badge-ring" cx={CX} cy={CX} r={40} fill="none" strokeWidth={1.5} />
                    <path className="mp-check" d="M112 131 L124 143 L149 117" fill="none" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                )}
              </svg>
              {!complete && (
                <div className="mp-center" aria-hidden data-center>
                  <span className="mp-count mono" data-count>
                    {Math.round(pct)}
                    <span className="mp-count-unit">%</span>
                  </span>
                  <span className="mp-center-label mono">{failed ? "Stopped" : running ? "Running" : "Idle"}</span>
                </div>
              )}
            </div>
            <p className="mp-widget-foot mono" aria-hidden>
              {complete ? "Catalog audit · done just now" : failed ? `Stopped · ${Math.round(pct)}%` : running ? `${Math.round(pct)}% · fixture` : "Ready"}
            </p>
          </div>

          <div className="mp-actions">
            <button type="button" className="mp-btn mp-btn-primary" onClick={() => commit(startRun(runRef.current))} data-action="start">
              Start task
            </button>
            <button type="button" className="mp-btn" onClick={() => commit(failRun(runRef.current))} data-action="fail">
              Fail mid-run
            </button>
            <button type="button" className="mp-btn" onClick={() => commit(resetRun(runRef.current))} data-action="reset">
              Reset
            </button>
          </div>
          <p className="mp-status" role="status" aria-live="polite" data-status>
            {statusText(run)}
          </p>
        </section>

        <aside className="mp-side" aria-label="Ring controls and motion readout">
          <section className="mp-panel" aria-labelledby="mp-knobs-title">
            <h2 id="mp-knobs-title" className="mp-panel-title">
              Knobs
            </h2>
            <p className="mp-note">Shared Knob from main. Drag around the dial, or focus and use arrow keys. Double-click restores the default.</p>
            <div className="mp-knobs">
              {(
                [
                  [KNOBS.weight, weight, setWeight],
                  [KNOBS.speed, speed, setSpeed],
                  [KNOBS.fringe, fringe, setFringe],
                ] as const
              ).map(([spec, value, set]) => (
                <div className="mp-knob" key={spec.key} data-knob-cell={spec.key}>
                  <Knob spec={spec} value={value} onChange={set} tone="obsidian" size={60} />
                  <span className="mp-knob-label">{spec.label}</span>
                  <output className="mp-knob-value mono" aria-label={`${spec.label} value`}>
                    {spec.key === "fringe" ? value.toFixed(2) : `${value.toFixed(2)}${"unit" in spec && spec.unit ? ` ${spec.unit}` : ""}`}
                  </output>
                </div>
              ))}
            </div>
          </section>

          <section className="mp-panel" aria-labelledby="mp-motion-title">
            <h2 id="mp-motion-title" className="mp-panel-title">
              Motion
            </h2>
            <dl className="mp-readout mono">
              <div>
                <dt>Loop</dt>
                <dd data-loop-state>{active ? (reduced ? "Stepping (reduced motion)" : "Animating") : "Stopped · 0 rAF"}</dd>
              </div>
              <div>
                <dt>Frames drawn</dt>
                <dd data-frames>{frames}</dd>
              </div>
              <div>
                <dt>On screen</dt>
                <dd>{onScreen ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Tab</dt>
                <dd>{tabVisible ? "Visible" : "Hidden"}</dd>
              </div>
              <div>
                <dt>Reduced motion</dt>
                <dd>{reduced ? "On · static jumps" : "Off"}</dd>
              </div>
            </dl>
            <p className="mp-note">
              Frames are scheduled only while a run is moving and the ring is on screen in a visible tab. Idle, complete, failed, hidden and
              offscreen schedule none.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}
