/**
 * Mercury Progress Ring (/lab/mercury-progress): pure state + fixture logic.
 * Progress is a scripted fixture ("Example data"); nothing here touches the DOM,
 * timers, or requestAnimationFrame, so the motion rules can be unit tested.
 */

export type RunPhase = "idle" | "running" | "complete" | "failed";

export interface RunState {
  phase: RunPhase;
  /** Scripted target progress, 0..100. */
  target: number;
  /** Displayed progress, 0..100 (eases toward target; equals target under reduced motion). */
  shown: number;
  /** True when this run was armed with "Fail mid-run". */
  failArmed: boolean;
  /** Fixture time already consumed by this run, ms. */
  elapsedMs: number;
  /** Run serial, bumped on every Start / Reset so stale frames are ignored. */
  runId: number;
}

export const FAIL_AT = 60;
/** Nominal fixture duration of a full run at Fill speed 1.00x. */
export const BASE_RUN_MS = 5200;
/** Time constant of the mercury catch-up ease, ms. */
export const EASE_TAU_MS = 140;
const SNAP = 0.05;

export const IDLE: RunState = { phase: "idle", target: 0, shown: 0, failArmed: false, elapsedMs: 0, runId: 0 };

/**
 * Scripted progress curve: piecewise linear over normalized time, with a quick
 * start, a slower middle and a settle into 100 (reference: 2 → 24 → 41 → 55 → 89 → 100).
 */
const CURVE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.06, 4],
  [0.22, 24],
  [0.4, 41],
  [0.58, 55],
  [0.72, 72],
  [0.86, 89],
  [1, 100],
];

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function progressCurve(t: number): number {
  const x = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  for (let i = 1; i < CURVE.length; i++) {
    const [t1, p1] = CURVE[i];
    if (x <= t1) {
      const [t0, p0] = CURVE[i - 1];
      const k = t1 === t0 ? 1 : (x - t0) / (t1 - t0);
      return p0 + (p1 - p0) * k;
    }
  }
  return 100;
}

/** Normalized fixture time at which the curve reaches progress p. */
export function timeAtProgress(p: number): number {
  const q = clamp(p, 0, 100);
  for (let i = 1; i < CURVE.length; i++) {
    const [t1, p1] = CURVE[i];
    if (q <= p1) {
      const [t0, p0] = CURVE[i - 1];
      return p1 === p0 ? t1 : t0 + ((q - p0) / (p1 - p0)) * (t1 - t0);
    }
  }
  return 1;
}

export const KNOBS = {
  weight: { type: "number", key: "ringWeight", label: "Ring weight", min: 2, max: 14, step: 0.5, value: 6, unit: "px" },
  speed: { type: "number", key: "fillSpeed", label: "Fill speed", min: 0.25, max: 3, step: 0.05, value: 1, unit: "x" },
  fringe: { type: "number", key: "fringe", label: "Fringe", min: 0, max: 1, step: 0.05, value: 0 },
} as const;

export interface KnobSettings {
  /** Ring stroke width in px. */
  strokePx: number;
  /** Playback rate multiplier for the fixture clock. */
  speed: number;
  /** 0..1 fringe amount; 0 = strictly monochrome. */
  fringe: number;
}

/** Map raw knob values to renderer settings (clamped to the declared ranges). */
export function mapKnobs(weight: number, speed: number, fringe: number): KnobSettings {
  const w = Number.isFinite(weight) ? weight : KNOBS.weight.value;
  const s = Number.isFinite(speed) ? speed : KNOBS.speed.value;
  const f = Number.isFinite(fringe) ? fringe : KNOBS.fringe.value;
  return {
    strokePx: clamp(w, KNOBS.weight.min, KNOBS.weight.max),
    speed: clamp(s, KNOBS.speed.min, KNOBS.speed.max),
    fringe: clamp(f, KNOBS.fringe.min, KNOBS.fringe.max),
  };
}

export function startRun(s: RunState): RunState {
  return { phase: "running", target: 0, shown: 0, failArmed: false, elapsedMs: 0, runId: s.runId + 1 };
}

export function failRun(s: RunState): RunState {
  if (s.phase === "running") {
    // Arm the stop; if the run is already past 60 it stops where it is.
    if (s.target >= FAIL_AT) return stopFailed(s);
    return { ...s, failArmed: true };
  }
  return { phase: "running", target: 0, shown: 0, failArmed: true, elapsedMs: 0, runId: s.runId + 1 };
}

function stopFailed(s: RunState): RunState {
  const stop = s.target >= FAIL_AT && s.shown >= FAIL_AT ? Math.max(FAIL_AT, s.shown) : FAIL_AT;
  return { ...s, phase: "failed", target: stop, shown: stop, failArmed: true };
}

export function resetRun(s: RunState): RunState {
  return { ...IDLE, runId: s.runId + 1 };
}

/**
 * Advance the fixture clock by dtMs and ease the displayed progress.
 * Terminal phases (idle, complete, failed) are returned unchanged.
 */
export function tick(s: RunState, dtMs: number, speed: number, reducedMotion: boolean): RunState {
  if (s.phase !== "running") return s;
  const dt = Math.max(0, Number.isFinite(dtMs) ? dtMs : 0);
  const elapsedMs = s.elapsedMs + dt * clamp(speed, KNOBS.speed.min, KNOBS.speed.max);
  const end = s.failArmed ? FAIL_AT : 100;
  const endMs = timeAtProgress(end) * BASE_RUN_MS;
  let target = Math.min(end, progressCurve(elapsedMs / BASE_RUN_MS));
  if (elapsedMs >= endMs) target = end;

  let shown: number;
  if (reducedMotion) {
    shown = target;
  } else {
    const k = 1 - Math.exp(-dt / EASE_TAU_MS);
    shown = s.shown + (target - s.shown) * k;
    if (Math.abs(target - shown) < SNAP) shown = target;
  }

  if (target >= end && shown >= end - 1e-9) {
    if (s.failArmed) return { ...s, elapsedMs, phase: "failed", target: FAIL_AT, shown: FAIL_AT };
    return { ...s, elapsedMs, phase: "complete", target: 100, shown: 100 };
  }
  return { ...s, elapsedMs, target, shown };
}

/** True while the displayed progress still has somewhere to animate. */
export function needsFrames(s: RunState): boolean {
  return s.phase === "running";
}

/** Reduced-motion stepping interval (ms): discrete jumps, never a sweep. */
export const REDUCED_STEP_MS = 400;

export function statusText(s: RunState): string {
  const pct = Math.round(s.shown);
  switch (s.phase) {
    case "idle":
      return "Idle. Ring empty.";
    case "running":
      return s.failArmed ? `Running, will stop at ${FAIL_AT}%.` : `Running, ${pct}%.`;
    case "complete":
      return "Complete, 100%.";
    case "failed":
      return `Stopped at ${Math.round(s.target)}%. Task did not finish.`;
  }
}

export function phaseLabel(s: RunState): string {
  switch (s.phase) {
    case "idle":
      return "Idle";
    case "running":
      return "Running";
    case "complete":
      return "Complete";
    case "failed":
      return "Stopped";
  }
}
