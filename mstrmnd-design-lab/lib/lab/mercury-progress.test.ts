import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BASE_RUN_MS,
  FAIL_AT,
  IDLE,
  KNOBS,
  failRun,
  mapKnobs,
  needsFrames,
  progressCurve,
  resetRun,
  startRun,
  tick,
  timeAtProgress,
  type RunState,
} from "./mercury-progress.ts";

function runToEnd(s: RunState, speed = 1, reduced = false, dt = 16.7, limit = 5000): RunState {
  let n = 0;
  while (s.phase === "running" && n++ < limit) s = tick(s, dt, speed, reduced);
  return s;
}

test("progress curve: starts at 0, ends at 100, monotonic, clamped", () => {
  assert.equal(progressCurve(0), 0);
  assert.equal(progressCurve(1), 100);
  assert.equal(progressCurve(-3), 0);
  assert.equal(progressCurve(7), 100);
  let prev = -1;
  for (let t = 0; t <= 1.0001; t += 0.005) {
    const p = progressCurve(t);
    assert.ok(p >= prev, `monotonic at ${t}`);
    prev = p;
  }
  assert.ok(Math.abs(progressCurve(timeAtProgress(60)) - 60) < 1e-9);
});

test("start task runs the scripted curve to 100% and completes", () => {
  let s = startRun(IDLE);
  assert.equal(s.phase, "running");
  const mid = tick(s, BASE_RUN_MS * 0.4, 1, false);
  assert.ok(mid.target > 35 && mid.target < 45, `mid target ${mid.target}`);
  assert.ok(mid.shown <= mid.target);
  s = runToEnd(s);
  assert.equal(s.phase, "complete");
  assert.equal(s.shown, 100);
  assert.equal(s.target, 100);
  assert.equal(needsFrames(s), false);
});

test("fill speed scales the fixture clock", () => {
  const slow = tick(startRun(IDLE), 1000, 0.5, true);
  const fast = tick(startRun(IDLE), 1000, 2, true);
  assert.ok(fast.target > slow.target);
  assert.ok(Math.abs(slow.target - progressCurve(500 / BASE_RUN_MS)) < 1e-9);
});

test("reduced motion jumps shown straight to target (no ease)", () => {
  const s = tick(startRun(IDLE), 700, 1, true);
  assert.equal(s.shown, s.target);
  const eased = tick(startRun(IDLE), 16, 1, false);
  assert.ok(eased.shown < eased.target);
});

test("fail mid-run stops at 60% without completing", () => {
  let s = failRun(startRun(IDLE));
  assert.equal(s.failArmed, true);
  s = runToEnd(s);
  assert.equal(s.phase, "failed");
  assert.equal(s.shown, FAIL_AT);
  assert.equal(s.target, FAIL_AT);
  assert.equal(needsFrames(s), false);
  // More ticks never move a failed run.
  assert.deepEqual(tick(s, 5000, 3, false), s);
});

test("fail mid-run from idle starts a run that stops at 60%", () => {
  const s = runToEnd(failRun(IDLE));
  assert.equal(s.phase, "failed");
  assert.equal(s.shown, FAIL_AT);
});

test("fail mid-run after passing 60 stops where it is, never completes", () => {
  let s = startRun(IDLE);
  while (s.target < 75) s = tick(s, 16.7, 1, true);
  s = runToEnd(failRun(s));
  assert.equal(s.phase, "failed");
  assert.ok(s.shown >= 75 && s.shown < 100);
});

test("reset returns to idle with empty ring from any phase", () => {
  for (const s of [runToEnd(startRun(IDLE)), runToEnd(failRun(IDLE)), tick(startRun(IDLE), 900, 1, false)]) {
    const r = resetRun(s);
    assert.equal(r.phase, "idle");
    assert.equal(r.shown, 0);
    assert.equal(r.target, 0);
    assert.equal(r.failArmed, false);
    assert.equal(needsFrames(r), false);
  }
  assert.equal(needsFrames(IDLE), false);
});

test("knob mapping: defaults and clamping", () => {
  assert.deepEqual(mapKnobs(KNOBS.weight.value, KNOBS.speed.value, KNOBS.fringe.value), { strokePx: 6, speed: 1, fringe: 0 });
  assert.equal(KNOBS.fringe.value, 0);
  assert.deepEqual(mapKnobs(99, 99, 5), { strokePx: 14, speed: 3, fringe: 1 });
  assert.deepEqual(mapKnobs(-1, 0, -2), { strokePx: 2, speed: 0.25, fringe: 0 });
  assert.deepEqual(mapKnobs(Number.NaN, Number.NaN, Number.NaN), { strokePx: 6, speed: 1, fringe: 0 });
  assert.equal(KNOBS.weight.label, "Ring weight");
  assert.equal(KNOBS.speed.label, "Fill speed");
  assert.equal(KNOBS.fringe.label, "Fringe");
});
