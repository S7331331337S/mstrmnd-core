import test from "node:test";
import assert from "node:assert/strict";
import {
  KNOB_SWEEP,
  knobAngle,
  knobAngleDelta,
  knobClampRotaryDelta,
  knobDetent,
  knobDrag,
  knobNudge,
  knobPointerAngle,
  knobRotaryDrag,
  type ControlSpec,
} from "./controls.ts";

const c: Extract<ControlSpec, { type: "number" }> = {
  type: "number",
  key: "warp",
  label: "Warp",
  min: 0,
  max: 2,
  step: 0.05,
  value: 0.5,
};

test("existing knob math is unchanged", () => {
  assert.equal(knobAngle(c, 0), -135);
  assert.equal(knobAngle(c, 1), 0);
  assert.equal(knobAngle(c, 2), 135);
  assert.equal(knobDetent(c, 0.52), 0.5);
  assert.equal(knobNudge(c, 0.5, 2), 0.6);
  assert.equal(knobDrag(c, 1, 110), 2);
});

test("knob rotary math: pointer angle, seam unwrap, clockwise increases, clamp with no wrap", () => {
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
