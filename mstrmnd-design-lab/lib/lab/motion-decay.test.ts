import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  CUTOFF_VISITS,
  INITIAL_MS,
  clearVisits,
  decayCurve,
  decayDuration,
  formatCurve,
  normalizeOptions,
  readVisits,
  storageKey,
  writeVisits,
  type StorageLike,
} from "./motion-decay.ts";

class MemStorage implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

test("defaults are 420ms and N = 5; options clamp to their ranges", () => {
  assert.deepEqual(normalizeOptions({}), { initialMs: 420, cutoffVisits: 5 });
  assert.deepEqual(normalizeOptions({ initialMs: 20, cutoffVisits: 1 }), { initialMs: INITIAL_MS.min, cutoffVisits: CUTOFF_VISITS.min });
  assert.deepEqual(normalizeOptions({ initialMs: 900, cutoffVisits: 40 }), { initialMs: INITIAL_MS.max, cutoffVisits: CUTOFF_VISITS.max });
});

test("spec example curve: 420ms → 315ms → 210ms → 105ms → 0ms (instant)", () => {
  const c = decayCurve({ initialMs: 420, cutoffVisits: 5 });
  assert.deepEqual(c, [420, 315, 210, 105, 0]);
  assert.equal(formatCurve(c), "420ms → 315ms → 210ms → 105ms → 0ms (instant)");
});

test("duration decays monotonically from visit 1 to N-1 and is exactly 0ms at visit >= N, for every N and several starting durations", () => {
  for (let n = CUTOFF_VISITS.min; n <= CUTOFF_VISITS.max; n++) {
    for (const initialMs of [100, 250, 420, 600]) {
      const o = { initialMs, cutoffVisits: n };
      assert.equal(decayDuration(1, o), initialMs, "visit 1 is the full duration");
      for (let v = 2; v < n; v++) assert.ok(decayDuration(v, o) < decayDuration(v - 1, o), "visit " + v + " shorter than " + (v - 1));
      if (n > 2) assert.ok(decayDuration(n - 1, o) > 0);
      for (const v of [n, n + 1, n + 7]) assert.equal(decayDuration(v, o), 0, "visit " + v + " is instant");
    }
  }
});

test("prefers-reduced-motion: reduce gives 0ms from visit 1", () => {
  for (let v = 0; v <= 12; v++) assert.equal(decayDuration(v, { initialMs: 600, cutoffVisits: 10 }, true), 0);
  assert.deepEqual(decayCurve({ initialMs: 420, cutoffVisits: 5 }, true), [0, 0, 0, 0, 0]);
});

test("visit count persists in localStorage under the key and resets cleanly", () => {
  const s = new MemStorage();
  assert.equal(readVisits(s, "lab"), 0);
  writeVisits(s, "lab", 3);
  assert.equal(s.getItem(storageKey("lab")), "3");
  assert.equal(readVisits(s, "lab"), 3, "a fresh read (reload) sees the stored count");
  assert.equal(readVisits(s, "other"), 0, "keys are separate");
  clearVisits(s, "lab");
  assert.equal(readVisits(s, "lab"), 0);
  assert.equal(s.getItem(storageKey("lab")), null);
  s.setItem(storageKey("lab"), "garbage");
  assert.equal(readVisits(s, "lab"), 0, "bad stored values fall back to 0");
  assert.equal(readVisits(null, "lab"), 0, "no storage is safe");
});

test("route imports main's shared Knob and copies no knob code", () => {
  const dir = new URL("../../app/lab/motion-decay/", import.meta.url);
  const files = readdirSync(dir);
  const src = files.map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  const code = files.filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  assert.match(src, /import\s*\{[^}]*\bKnob\b[^}]*\}\s*from\s*"@\/app\/_components\/controls"/);
  assert.equal((src.match(/<Knob\b/g) ?? []).length, 2, "two shared knobs rendered");
  for (const marker of ["role=\"slider\"", "knobAngle", "conic-gradient", "KNOB_DEAD_ZONE", "knobRotaryDrag", "setPointerCapture", "aria-valuenow"]) {
    assert.ok(!code.includes(marker), "no copied knob code: " + marker);
  }
  assert.ok(!files.some((f) => /knob/i.test(f)), "no knob file in the route");
  const shared = readFileSync(new URL("../../app/_components/controls/knob.tsx", import.meta.url), "utf8");
  assert.match(shared, /export function Knob\(/);
});

test("hook is zero-dependency and schedules no idle frames", () => {
  const hook = readFileSync(new URL("./use-decay-motion.ts", import.meta.url), "utf8");
  for (const m of hook.matchAll(/from\s+"([^"]+)"/g)) assert.ok(m[1] === "react" || m[1].startsWith("./"), m[1]);
  assert.doesNotMatch(hook, /requestAnimationFrame|setInterval|setTimeout/);
});
