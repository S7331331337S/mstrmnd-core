/** Parameters, presets, control-style preference, and URL query round-trip for the Light Field lab.
 *  Defaults and ranges match the design-lab /shader ChromeField knobs (CHROME_FIELD_DEFAULTS). */

import { CHROME_FIELD_DEFAULTS } from "@/chrome-field/chrome-field-source";

export type LightFieldParams = {
  blobs: number;
  viscosity: number;
  speed: number;
  specular: number;
  /** Chromatic fringe at specular edges. 0 is monochrome mercury. */
  dispersion: number;
  /** Opt-in highlight softening (ChromeField `soften`). 0 keeps hairline strip lights; the default look turns it on. Preset/URL only, no knob. */
  soften: number;
};

export type ParamKey = keyof LightFieldParams;

export const PARAM_META: Record<ParamKey, { label: string; hint: string; min: number; max: number; step: number; q: string }> = {
  blobs: { label: "Blob count", hint: "Metaballs on two crossing strands", min: 2, max: 12, step: 1, q: "b" },
  viscosity: { label: "Viscosity", hint: "Merge radius and flow speed", min: 0, max: 1, step: 0.01, q: "v" },
  speed: { label: "Speed", hint: "Time scale", min: 0.1, max: 3, step: 0.05, q: "s" },
  specular: { label: "Specular", hint: "Sharp point highlights", min: 0, max: 2, step: 0.05, q: "k" },
  dispersion: { label: "Dispersion", hint: "Chromatic fringe at specular edges", min: 0, max: 1, step: 0.01, q: "d" },
  soften: { label: "Soften", hint: "Widen hairline highlights into soft bands", min: 0, max: 1, step: 0.01, q: "f" },
};

export const PARAM_KEYS = Object.keys(PARAM_META) as ParamKey[];
/** Keys that get a control in the UI. `soften` is a look attribute carried by presets and the URL. */
export const CONTROL_KEYS = PARAM_KEYS.filter((k) => k !== "soften");

export const PRESETS = [
  {
    id: "chrome",
    label: "Liquid Chrome",
    params: {
      blobs: CHROME_FIELD_DEFAULTS.blobs,
      viscosity: CHROME_FIELD_DEFAULTS.viscosity,
      speed: CHROME_FIELD_DEFAULTS.speed,
      specular: CHROME_FIELD_DEFAULTS.specular,
      dispersion: CHROME_FIELD_DEFAULTS.dispersion,
      soften: 0.7,
    },
  },
  { id: "bloom", label: "Slow Bloom", params: { blobs: 10, viscosity: 0.8, speed: 0.55, specular: 0.85, dispersion: 0.55, soften: 0 } },
  { id: "pour", label: "Oil Pour", params: { blobs: 12, viscosity: 0.85, speed: 1.4, specular: 1.2, dispersion: 1, soften: 0 } },
  { id: "hairline", label: "Hairline", params: { blobs: 6, viscosity: 0.25, speed: 0.7, specular: 1.6, dispersion: 0.45, soften: 0 } },
  { id: "mercury", label: "Mercury", params: { blobs: 4, viscosity: 0.6, speed: 0.4, specular: 1.3, dispersion: 0, soften: 0.35 } },
] as const satisfies readonly { id: string; label: string; params: LightFieldParams }[];

export type PresetId = (typeof PRESETS)[number]["id"];

/** No query param (and no matching preset id) resolves to Liquid Chrome — the same defaults as /shader. */
export const DEFAULT_PARAMS: LightFieldParams = { ...PRESETS[0].params };

export const UI_MODES = ["knobs", "sliders"] as const;
export type UiMode = (typeof UI_MODES)[number];
export const DEFAULT_UI: UiMode = "knobs";
export const UI_STORAGE_KEY = "mstrmnd.lab.light-field.ui";
export const UI_QUERY = "ui";
export const DEBUG_QUERY = "debug";

const clamp = (k: ParamKey, v: number) => Math.min(PARAM_META[k].max, Math.max(PARAM_META[k].min, v));
const round = (k: ParamKey, v: number) => {
  const step = PARAM_META[k].step;
  if (step >= 1) return Math.round(v);
  const d = step < 0.05 ? 2 : 2;
  return Math.round(v * 10 ** d) / 10 ** d;
};

type Query = Record<string, string | string[] | undefined> | URLSearchParams;

function get(q: Query, key: string): string | undefined {
  if (q instanceof URLSearchParams) return q.get(key) ?? undefined;
  const v = q[key];
  return Array.isArray(v) ? v[0] : v;
}

/** `?p=pour` picks a preset; explicit `b v s k d` values override it. Invalid values are ignored. */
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

/** `?ui=sliders` or `?ui=knobs`. Anything else (or a missing param) returns null so the client can use localStorage. */
export function parseUiMode(q: Query): UiMode | null {
  const raw = get(q, UI_QUERY);
  return raw === "knobs" || raw === "sliders" ? raw : null;
}

/** `?debug` or `?debug=1` shows the live backend readout. `?debug=0` / `?debug=false` stay off. */
export function parseDebug(q: Query): boolean {
  if (q instanceof URLSearchParams) {
    if (!q.has(DEBUG_QUERY)) return false;
    const raw = q.get(DEBUG_QUERY);
    return raw !== "0" && raw !== "false";
  }
  if (!(DEBUG_QUERY in q)) return false;
  const raw = get(q, DEBUG_QUERY);
  return raw !== "0" && raw !== "false";
}

export function matchPreset(p: LightFieldParams): PresetId | null {
  const hit = PRESETS.find((pre) => PARAM_KEYS.every((k) => Math.abs(pre.params[k] - p[k]) < 0.001));
  return hit ? hit.id : null;
}

export function paramsToQuery(p: LightFieldParams, ui?: UiMode, debug?: boolean): string {
  const sp = new URLSearchParams();
  const preset = matchPreset(p);
  if (preset) sp.set("p", preset);
  for (const k of PARAM_KEYS) sp.set(PARAM_META[k].q, String(round(k, p[k])));
  if (ui) sp.set(UI_QUERY, ui);
  if (debug) sp.set(DEBUG_QUERY, "1");
  return sp.toString();
}
