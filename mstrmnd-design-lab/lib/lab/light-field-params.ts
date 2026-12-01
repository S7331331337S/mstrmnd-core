/** Parameters, presets and URL query round-trip for the Light Field lab. */

export type LightFieldParams = {
  /** Film thickness: how many interference bands cross the field. */
  thickness: number;
  /** Flow speed (0 freezes the film). */
  flow: number;
  /** Film grain. */
  grain: number;
  /** Cursor-driven refraction strength. */
  refraction: number;
  /** How much of the field the film covers (the base stays dominant). */
  intensity: number;
};

export type ParamKey = keyof LightFieldParams;

export const PARAM_META: Record<ParamKey, { label: string; hint: string; min: number; max: number; step: number; q: string }> = {
  thickness: { label: "Film thickness", hint: "Band density", min: 0.2, max: 2, step: 0.05, q: "t" },
  flow: { label: "Flow speed", hint: "Drift rate", min: 0, max: 2, step: 0.05, q: "f" },
  grain: { label: "Grain", hint: "Surface texture", min: 0, max: 1, step: 0.05, q: "g" },
  refraction: { label: "Cursor refraction", hint: "Bend around the pointer", min: 0, max: 1.5, step: 0.05, q: "r" },
  intensity: { label: "Intensity", hint: "Film coverage", min: 0, max: 1, step: 0.05, q: "i" },
};

export const PARAM_KEYS = Object.keys(PARAM_META) as ParamKey[];

export const PRESETS = [
  { id: "bloom", label: "Slow Bloom", params: { thickness: 1, flow: 0.45, grain: 0.35, refraction: 0.7, intensity: 0.7 } },
  { id: "pour", label: "Oil Pour", params: { thickness: 1.6, flow: 0.9, grain: 0.2, refraction: 1, intensity: 0.9 } },
  { id: "hairline", label: "Hairline", params: { thickness: 0.45, flow: 0.25, grain: 0.5, refraction: 0.4, intensity: 0.5 } },
] as const satisfies readonly { id: string; label: string; params: LightFieldParams }[];

export type PresetId = (typeof PRESETS)[number]["id"];

export const DEFAULT_PARAMS: LightFieldParams = { ...PRESETS[0].params };

const clamp = (k: ParamKey, v: number) => Math.min(PARAM_META[k].max, Math.max(PARAM_META[k].min, v));
const round = (v: number) => Math.round(v * 100) / 100;

type Query = Record<string, string | string[] | undefined> | URLSearchParams;

function get(q: Query, key: string): string | undefined {
  if (q instanceof URLSearchParams) return q.get(key) ?? undefined;
  const v = q[key];
  return Array.isArray(v) ? v[0] : v;
}

/** `?p=pour` picks a preset; explicit `t f g r i` values override it. Invalid values are ignored. */
export function parseParams(q: Query): LightFieldParams {
  const presetId = get(q, "p");
  const base = PRESETS.find((p) => p.id === presetId)?.params ?? DEFAULT_PARAMS;
  const out: LightFieldParams = { ...base };
  for (const k of PARAM_KEYS) {
    const raw = get(q, PARAM_META[k].q);
    if (raw === undefined || raw.trim() === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n)) out[k] = clamp(k, n);
  }
  return out;
}

export function matchPreset(p: LightFieldParams): PresetId | null {
  const hit = PRESETS.find((pre) => PARAM_KEYS.every((k) => Math.abs(pre.params[k] - p[k]) < 0.001));
  return hit ? hit.id : null;
}

export function paramsToQuery(p: LightFieldParams): string {
  const sp = new URLSearchParams();
  const preset = matchPreset(p);
  if (preset) sp.set("p", preset);
  for (const k of PARAM_KEYS) sp.set(PARAM_META[k].q, String(round(p[k])));
  return sp.toString();
}
