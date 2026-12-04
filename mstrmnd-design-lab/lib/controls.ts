/**
 * Control panels: a small, JSON-only description of tunable parameters
 * (sliders, toggles, choices, colors) shared by every surface that shows
 * knobs: the chat model settings, the `show_shader` card and the generic
 * `show_controls` genUI card. The agent only ever supplies data (names,
 * ranges, defaults); the client draws the controls (`ControlPanel`) and
 * clamps every value through `coerceValues`, so a stored or typed value can
 * never fall outside what the spec declared.
 */
import { z } from "zod";

const key = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,23}$/, "Use letters, digits and _ (max 24), not starting with a digit.");
const label = z.string().trim().min(1).max(48);
const hint = z.string().trim().max(160).optional();
const finite = z.number().finite();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #RRGGBB color.");

const numberControl = z.object({
  type: z.literal("number"),
  key,
  label,
  hint,
  min: finite,
  max: finite,
  step: finite.positive().optional(),
  value: finite,
  unit: z.string().trim().max(8).optional(),
});

const toggleControl = z.object({ type: z.literal("toggle"), key, label, hint, value: z.boolean() });

const selectControl = z.object({
  type: z.literal("select"),
  key,
  label,
  hint,
  options: z
    .array(z.object({ value: z.string().trim().min(1).max(40), label: z.string().trim().min(1).max(40) }))
    .min(2)
    .max(8),
  value: z.string().trim().min(1).max(40),
});

const colorControl = z.object({ type: z.literal("color"), key, label, hint, value: hex });

export const controlSchema = z
  .discriminatedUnion("type", [numberControl, toggleControl, selectControl, colorControl])
  .superRefine((c, ctx) => {
    if (c.type === "number") {
      if (c.max <= c.min) ctx.addIssue({ code: "custom", message: `${c.key}: max must be greater than min.` });
      if (c.value < c.min || c.value > c.max) ctx.addIssue({ code: "custom", message: `${c.key}: value must be within min and max.` });
    }
    if (c.type === "select" && !c.options.some((o) => o.value === c.value)) {
      ctx.addIssue({ code: "custom", message: `${c.key}: value must be one of the options.` });
    }
  });

export const MAX_CONTROLS = 12;

export const controlsSchema = z
  .array(controlSchema)
  .min(1)
  .max(MAX_CONTROLS)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    for (const c of list) {
      if (seen.has(c.key)) ctx.addIssue({ code: "custom", message: `Duplicate control key "${c.key}".` });
      seen.add(c.key);
    }
  });

export type ControlSpec = z.infer<typeof controlSchema>;
export type ControlValue = number | boolean | string;
export type ControlValues = Record<string, ControlValue>;

/** Digits needed to show multiples of `step` exactly (0.05 → 2, 1 → 0). */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  let d = 0;
  while (d < 6 && Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-9) d++;
  return d;
}

/** Default step: 1/100 of the range, rounded to a tidy power of ten. */
export function stepOf(c: Extract<ControlSpec, { type: "number" }>): number {
  if (c.step) return c.step;
  const raw = (c.max - c.min) / 100;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * pow;
}

/** Clamp to [min,max] and snap to the step grid anchored at min. */
export function snap(c: Extract<ControlSpec, { type: "number" }>, v: number): number {
  const step = stepOf(c);
  const clamped = Math.min(c.max, Math.max(c.min, v));
  const snapped = c.min + Math.round((clamped - c.min) / step) * step;
  const d = Math.max(decimalsOf(step), decimalsOf(c.min));
  return Math.min(c.max, Math.max(c.min, Number(snapped.toFixed(d))));
}

export function formatNumber(c: Extract<ControlSpec, { type: "number" }>, v: number): string {
  const d = Math.max(decimalsOf(stepOf(c)), decimalsOf(c.min));
  return `${v.toFixed(d)}${c.unit ?? ""}`;
}

export function defaultValues(controls: readonly ControlSpec[]): ControlValues {
  return Object.fromEntries(controls.map((c) => [c.key, c.value]));
}

/**
 * Validate untrusted values against the spec. Unknown keys are dropped,
 * missing or invalid entries fall back to the declared default.
 */
export function coerceValues(controls: readonly ControlSpec[], raw: unknown): ControlValues {
  const src = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: ControlValues = {};
  for (const c of controls) {
    const v = src[c.key];
    if (c.type === "number") out[c.key] = typeof v === "number" && Number.isFinite(v) ? snap(c, v) : c.value;
    else if (c.type === "toggle") out[c.key] = typeof v === "boolean" ? v : c.value;
    else if (c.type === "select") out[c.key] = typeof v === "string" && c.options.some((o) => o.value === v) ? v : c.value;
    else out[c.key] = typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : c.value;
  }
  return out;
}

/** A one-line description of the current values, used when sending them back to the agent. */
export function describeValues(controls: readonly ControlSpec[], values: ControlValues): string {
  return controls
    .map((c) => {
      const v = values[c.key] ?? c.value;
      if (c.type === "number") return `${c.key}=${formatNumber(c, v as number)}`;
      return `${c.key}=${String(v)}`;
    })
    .join(", ");
}

export function isDefault(controls: readonly ControlSpec[], values: ControlValues): boolean {
  return controls.every((c) => values[c.key] === undefined || values[c.key] === c.value);
}

/* ------------------------------------------------------------------ knobs */

type NumberControl = Extract<ControlSpec, { type: "number" }>;

/** A rotary knob sweeps 270 degrees, from 7:30 to 4:30 on the dial. */
export const KNOB_SWEEP = 270;

/** Dial angle in degrees, -135 (min) to +135 (max), 0 pointing up. */
export function knobAngle(c: NumberControl, v: number): number {
  const range = c.max - c.min;
  const t = range > 0 ? Math.min(1, Math.max(0, (v - c.min) / range)) : 0;
  return -KNOB_SWEEP / 2 + t * KNOB_SWEEP;
}

/**
 * Detents: a turn lands exactly on the declared default and on both ends
 * when it passes within 2.5% of them (the click you feel on hardware), then
 * snaps to the step grid like everything else.
 */
export function knobDetent(c: NumberControl, raw: number): number {
  const range = c.max - c.min;
  const pull = range * 0.025;
  for (const stop of [c.value, c.min, c.max]) if (Math.abs(raw - stop) <= pull) return snap(c, stop);
  return snap(c, raw);
}

/** Move by whole steps (keyboard, wheel). `steps` may be negative or fractional-free. */
export function knobNudge(c: NumberControl, v: number, steps: number): number {
  return snap(c, v + steps * stepOf(c));
}

/** Pointer travel (px, up is positive) to a new value; `fine` is 4x slower. */
export function knobDrag(c: NumberControl, startValue: number, dy: number, fine = false, fullTravel = 220): number {
  const per = (c.max - c.min) / (fine ? fullTravel * 4 : fullTravel);
  return knobDetent(c, startValue + dy * per);
}

/** Pointer must be at least this far from the cap centre (px) or the angle is ignored. */
export const KNOB_DEAD_ZONE = 8;

/**
 * Angle of a pointer around a knob centre, in degrees: 0 is straight up,
 * clockwise is positive, range (−180, 180].
 */
export function knobPointerAngle(cx: number, cy: number, x: number, y: number): number {
  return (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
}

/**
 * Smallest signed clockwise delta from one angle to the next, unwrapping
 * across the ±180° seam so a continuous circle does not jump.
 */
export function knobAngleDelta(fromDeg: number, toDeg: number): number {
  let d = toDeg - fromDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Clamp an accumulated rotary delta so the value never wraps from max to min
 * (or min to max). Further motion past a stop is dropped; motion back from
 * a stop takes effect immediately. `fine` (Shift) stretches travel 4×, same
 * as vertical drag.
 */
export function knobClampRotaryDelta(c: NumberControl, startValue: number, deltaDeg: number, fine = false, sweep = KNOB_SWEEP): number {
  const range = c.max - c.min;
  if (!(range > 0)) return 0;
  const travel = fine ? sweep * 4 : sweep;
  const maxDelta = ((c.max - startValue) / range) * travel;
  const minDelta = ((c.min - startValue) / range) * travel;
  return Math.min(maxDelta, Math.max(minDelta, deltaDeg));
}

/**
 * Map an accumulated clockwise angle delta onto the control range. The
 * existing 270° sweep covers min..max (or 1080° when `fine`). Always
 * detents and clamps; never wraps.
 */
export function knobRotaryDrag(c: NumberControl, startValue: number, deltaDeg: number, fine = false, sweep = KNOB_SWEEP): number {
  const range = c.max - c.min;
  const travel = fine ? sweep * 4 : sweep;
  const raw = startValue + (travel === 0 ? 0 : (deltaDeg / travel) * range);
  return knobDetent(c, raw);
}
