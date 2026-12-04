import test from "node:test";
import assert from "node:assert/strict";
import { coerceValues, controlsSchema, decimalsOf, defaultValues, describeValues, formatNumber, isDefault, snap, stepOf, type ControlSpec } from "../lib/controls";
import { controlsCardSchema, parseGenUi, GENUI } from "../lib/genui";

const num = (over: Partial<Extract<ControlSpec, { type: "number" }>> = {}): Extract<ControlSpec, { type: "number" }> => ({
  type: "number",
  key: "speed",
  label: "Speed",
  min: 0,
  max: 3,
  step: 0.05,
  value: 1,
  ...over,
});

test("number controls snap to the step grid and clamp to the range", () => {
  const c = num();
  assert.equal(snap(c, 1.234), 1.25);
  assert.equal(snap(c, -5), 0);
  assert.equal(snap(c, 99), 3);
  assert.equal(snap(num({ min: 0.2, max: 1, step: 0.3, value: 0.5 }), 0.7), 0.8);
  assert.equal(decimalsOf(0.05), 2);
  assert.equal(decimalsOf(1), 0);
  assert.equal(formatNumber(c, 1.25), "1.25");
  assert.equal(formatNumber(num({ step: 1, max: 10, unit: "%", value: 5 }), 7), "7%");
});

test("a missing step falls back to a tidy 1/100th of the range", () => {
  assert.equal(stepOf(num({ step: undefined, min: 0, max: 1 })), 0.01);
  assert.equal(stepOf(num({ step: undefined, min: 0, max: 100 })), 1);
  assert.equal(stepOf(num({ step: undefined, min: 0, max: 1000 })), 10);
});

const mixed: ControlSpec[] = [
  num(),
  { type: "toggle", key: "stalled", label: "Include stalled", value: false },
  { type: "select", key: "horizon", label: "Horizon", options: [{ value: "4w", label: "4w" }, { value: "8w", label: "8w" }], value: "8w" },
  { type: "color", key: "accent", label: "Accent", value: "#d8d8d8" },
];

test("coerceValues drops unknown keys and repairs invalid ones from the declared defaults", () => {
  const out = coerceValues(mixed, { speed: 9, stalled: "yes", horizon: "99w", accent: "red", evil: 1 });
  assert.deepEqual(out, { speed: 3, stalled: false, horizon: "8w", accent: "#d8d8d8" });
  assert.deepEqual(coerceValues(mixed, { speed: 0.5, stalled: true, horizon: "4w", accent: "#FFAA00" }), { speed: 0.5, stalled: true, horizon: "4w", accent: "#ffaa00" });
  assert.deepEqual(coerceValues(mixed, null), defaultValues(mixed));
  assert.equal(isDefault(mixed, defaultValues(mixed)), true);
  assert.equal(isDefault(mixed, { ...defaultValues(mixed), speed: 2 }), false);
});

test("describeValues is a one-line summary the agent can read back", () => {
  assert.equal(describeValues(mixed, { speed: 1.25, stalled: true, horizon: "4w", accent: "#ffaa00" }), "speed=1.25, stalled=true, horizon=4w, accent=#ffaa00");
});

test("the controls schema rejects bad ranges, duplicate keys and unknown options", () => {
  assert.equal(controlsSchema.safeParse(mixed).success, true);
  assert.equal(controlsSchema.safeParse([num({ max: 0 })]).success, false, "max must exceed min");
  assert.equal(controlsSchema.safeParse([num({ value: 9 })]).success, false, "value within range");
  assert.equal(controlsSchema.safeParse([num(), num()]).success, false, "unique keys");
  assert.equal(controlsSchema.safeParse([num({ key: "1bad" })]).success, false, "key shape");
  assert.equal(controlsSchema.safeParse([{ ...mixed[2], value: "zz" }]).success, false, "select value in options");
  assert.equal(controlsSchema.safeParse([{ ...mixed[3], value: "#12" }]).success, false, "hex colors only");
  assert.equal(controlsSchema.safeParse([]).success, false);
  assert.equal(controlsSchema.safeParse(Array.from({ length: 13 }, (_, i) => num({ key: `k${i}` }))).success, false, "max 12");
});

test("show_controls is a registered genUI card and re-validates its stored output", () => {
  assert.ok("show_controls" in GENUI);
  const spec = { title: "Tune", controls: mixed };
  assert.equal(controlsCardSchema.safeParse(spec).success, true);
  assert.equal(parseGenUi("show_controls", { ui: "show_controls", rendered: true, spec }).ok, true);
  assert.equal(parseGenUi("show_controls", { spec: { controls: [] } }).ok, false);
});

test("knob math: sweep angle, detents at the ends and the default, drag, nudge", async () => {
  const { knobAngle, knobDetent, knobDrag, knobNudge } = await import("../lib/controls");
  const c = { type: "number" as const, key: "warp", label: "Warp", min: 0, max: 2, step: 0.05, value: 0.5 };
  assert.equal(knobAngle(c, 0), -135);
  assert.equal(knobAngle(c, 1), 0);
  assert.equal(knobAngle(c, 2), 135);
  assert.equal(knobAngle(c, 99), 135, "out of range is clamped");
  assert.equal(knobDetent(c, 0.52), 0.5, "clicks onto the default");
  assert.equal(knobDetent(c, 1.97), 2, "clicks onto the end");
  assert.equal(knobDetent(c, 0.9), 0.9, "otherwise snaps to the step grid");
  assert.equal(knobNudge(c, 0.5, 2), 0.6);
  assert.equal(knobNudge(c, 2, 1), 2, "never leaves the range");
  assert.equal(knobDrag(c, 1, 110), 2, "half the travel moves half the range");
  assert.ok(knobDrag(c, 1, 22, true) < knobDrag(c, 1, 22, false), "shift is finer");
  assert.equal(knobDrag(c, 1, -9999), 0, "dragging past the end pins to min");
});

test("knob rotary math: pointer angle, seam unwrap, clockwise increases, clamp with no wrap", async () => {
  const {
    KNOB_SWEEP,
    knobAngleDelta,
    knobClampRotaryDelta,
    knobPointerAngle,
    knobRotaryDrag,
  } = await import("../lib/controls");
  const c = { type: "number" as const, key: "warp", label: "Warp", min: 0, max: 2, step: 0.05, value: 0.5 };

  assert.equal(knobPointerAngle(0, 0, 0, -1), 0, "straight up is 0");
  assert.equal(knobPointerAngle(0, 0, 1, 0), 90, "right is +90 (clockwise)");
  assert.equal(knobPointerAngle(0, 0, 0, 1), 180, "down is 180");
  assert.equal(knobPointerAngle(0, 0, -1, 0), -90, "left is -90");
  assert.equal(knobPointerAngle(10, 20, 10, 10), 0, "up from a non-origin centre");

  assert.equal(knobAngleDelta(170, -170), 20, "clockwise across the ±180 seam");
  assert.equal(knobAngleDelta(-170, 170), -20, "counter-clockwise across the seam");
  assert.equal(knobAngleDelta(10, 40), 30);
  assert.equal(knobAngleDelta(40, 10), -30);
  assert.equal(knobAngleDelta(0, 180), 180);
  assert.equal(knobAngleDelta(180, 0), -180);
  // a full circle of tiny steps that cross the seam sums to ~360, not 0
  let sum = 0;
  let a = 150;
  for (const b of [170, -170, -150, -90, 0, 90, 150]) {
    sum += knobAngleDelta(a, b);
    a = b;
  }
  assert.ok(Math.abs(sum - 360) < 1e-9, `unwrapped full circle is 360, got ${sum}`);

  assert.equal(knobRotaryDrag(c, 1, 90), 1.65, "clockwise +90° of a 270° / 2 range raises the value");
  assert.equal(knobRotaryDrag(c, 1, -90), 0.35, "counter-clockwise lowers the value");
  assert.equal(knobRotaryDrag(c, 0, KNOB_SWEEP), 2, "a full sweep covers the range");
  assert.equal(knobRotaryDrag(c, 0, 400), 2, "past the end pins to max, no wrap to min");
  assert.equal(knobRotaryDrag(c, 2, -400), 0, "past the start pins to min, no wrap to max");
  assert.ok(knobRotaryDrag(c, 1, 90, true) < knobRotaryDrag(c, 1, 90, false), "shift is finer");

  assert.equal(knobClampRotaryDelta(c, 2, 90), 0, "at max, further clockwise is dropped");
  assert.equal(knobClampRotaryDelta(c, 0, -90), 0, "at min, further counter-clockwise is dropped");
  assert.equal(knobClampRotaryDelta(c, 0, 400), KNOB_SWEEP, "overshoot is clipped to one sweep");
  assert.equal(knobClampRotaryDelta(c, 0, -10), 0);
  assert.equal(knobRotaryDrag(c, 0, knobClampRotaryDelta(c, 0, 90)), 0.65);
});
