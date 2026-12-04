/**
 * Agent at the Mixing Desk: the controls, their bounds and the named scenes.
 * One list feeds the panel (ControlPanel from main), the agent's UI SDK
 * NumberInputs, the model's tool schemas and the chrome shader, so a range can
 * never disagree between what the agent is told and what the knob accepts.
 */
import { CHROME_FIELD_DEFAULTS } from "@/chrome-field";
import { snap, type ControlSpec } from "@/lib/controls";

type NumberSpec = Extract<ControlSpec, { type: "number" }>;

export const DESK_KEYS = ["blobs", "viscosity", "specular", "dispersion", "speed", "anchor", "mark"] as const;
export type DeskKey = (typeof DESK_KEYS)[number];
export type DeskValues = Record<DeskKey, number>;

const d = CHROME_FIELD_DEFAULTS;

/** Rotary knobs (hardware ControlPanel). */
export const KNOBS: readonly NumberSpec[] = [
  { type: "number", key: "blobs", label: "Blob count", min: 2, max: 12, step: 1, value: d.blobs },
  { type: "number", key: "viscosity", label: "Viscosity", min: 0, max: 1, step: 0.01, value: d.viscosity },
  { type: "number", key: "specular", label: "Specular", min: 0, max: 2, step: 0.05, value: d.specular },
  { type: "number", key: "dispersion", label: "Fringe", min: 0, max: 1, step: 0.01, value: d.dispersion },
];

/** Linear faders (slider ControlPanel). */
export const FADERS: readonly NumberSpec[] = [
  { type: "number", key: "speed", label: "Speed", min: 0.1, max: 3, step: 0.05, value: d.speed, unit: "×" },
  { type: "number", key: "anchor", label: "Position", min: -1, max: 1, step: 0.05, value: d.anchor },
  { type: "number", key: "mark", label: "Coalesce", min: 0, max: 1, step: 0.01, value: d.mark },
];

export const DESK_SPECS: Record<DeskKey, NumberSpec> = Object.fromEntries(
  [...KNOBS, ...FADERS].map((s) => [s.key, s]),
) as Record<DeskKey, NumberSpec>;

export const DESK_DEFAULTS: DeskValues = Object.fromEntries(DESK_KEYS.map((k) => [k, DESK_SPECS[k].value])) as DeskValues;

export function isDeskKey(k: unknown): k is DeskKey {
  return typeof k === "string" && (DESK_KEYS as readonly string[]).includes(k);
}

/** Clamp and snap an untrusted number to a control's range. `clamped` says whether it had to move. */
export function clampDesk(key: DeskKey, raw: number): { value: number; clamped: boolean } {
  const spec = DESK_SPECS[key];
  const v = Number.isFinite(raw) ? raw : spec.value;
  const value = snap(spec, v);
  return { value, clamped: Math.abs(value - v) > 1e-9 };
}

export const SCENES = {
  calm: { label: "Calm", values: { blobs: 6, viscosity: 0.85, speed: 0.4, specular: 0.7 } },
  storm: { label: "Storm", values: { blobs: 12, viscosity: 0.3, speed: 2.2, specular: 1.6 } },
  studio: { label: "Studio", values: { blobs: d.blobs, viscosity: d.viscosity, speed: d.speed, specular: d.specular, dispersion: 0, anchor: 0, mark: 0 } },
  pool: { label: "Pool", values: { blobs: 4, viscosity: 0.95, speed: 0.25, specular: 1.2, mark: 0.8 } },
} as const satisfies Record<string, { label: string; values: Partial<DeskValues> }>;
export type SceneName = keyof typeof SCENES;
export const SCENE_NAMES = Object.keys(SCENES) as SceneName[];

/** The ranges in words, for the tool descriptions the model reads. */
export function describeRanges(): string {
  return DESK_KEYS.map((k) => {
    const s = DESK_SPECS[k];
    return `${k} ("${s.label}") ${s.min}–${s.max}, step ${s.step}, default ${s.value}`;
  }).join("; ");
}
