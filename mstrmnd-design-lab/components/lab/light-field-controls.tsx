"use client";

import { useEffect, useId, useState, type CSSProperties } from "react";
import { Knob } from "@/app/_components/controls/knob";
import type { ControlSpec } from "@/lib/controls";
import {
  DEFAULT_PARAMS,
  CONTROL_KEYS,
  PARAM_META,
  PRESETS,
  matchPreset,
  type LightFieldParams,
  type ParamKey,
  type UiMode,
} from "@/lib/lab/light-field-params";

type Props = {
  params: LightFieldParams;
  onChange: (next: LightFieldParams) => void;
  ui: UiMode;
  onUiChange: (next: UiMode) => void;
};

function numberSpec(k: ParamKey): Extract<ControlSpec, { type: "number" }> {
  const m = PARAM_META[k];
  return {
    type: "number",
    key: k,
    label: m.label,
    hint: m.hint,
    min: m.min,
    max: m.max,
    step: m.step,
    value: DEFAULT_PARAMS[k],
  };
}

function formatValue(k: ParamKey, v: number): string {
  return PARAM_META[k].step >= 1 ? String(Math.round(v)) : v.toFixed(2);
}

/** Shorter knobs and tighter stacking when the 800px-tall lab viewport is in play. */
function useCompactPanel() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-height: 850px)");
    const upd = () => setCompact(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);
  return compact;
}

/** Fingers need bigger knobs than cursors (iPad, phones). */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const upd = () => setCoarse(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);
  return coarse;
}

/** Presets, a Sliders / Knobs toggle, and either hardware knobs or range sliders. */
export function LightFieldControls({ params, onChange, ui, onUiChange }: Props) {
  const uid = useId();
  const active = matchPreset(params);
  const compact = useCompactPanel();
  const coarse = useCoarsePointer();
  return (
    <div className="lf-controls flex flex-col">
      <div role="group" aria-labelledby={`${uid}-presets`} className="lf-presets">
        <div id={`${uid}-presets`} className="mono text-[11px] uppercase tracking-[0.18em] text-muted-strong">
          Presets
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip pressable lf-chip"
              aria-pressed={active === p.id}
              data-selected={active === p.id ? "" : undefined}
              onClick={() => onChange({ ...p.params })}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div role="radiogroup" aria-label="Control style" data-testid="control-ui" className="lf-ui-toggle">
        {(["knobs", "sliders"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={ui === mode}
            className="lf-ui-option pressable"
            onClick={() => onUiChange(mode)}
          >
            {mode === "knobs" ? "Knobs" : "Sliders"}
          </button>
        ))}
      </div>

      {ui === "knobs" ? (
        <div className="lf-knob-grid">
          {CONTROL_KEYS.map((k: ParamKey, i) => {
            const m = PARAM_META[k];
            const id = `${uid}-${k}`;
            const spec = numberSpec(k);
            return (
              <div key={k} className="lf-knob-cell">
                <Knob
                  id={id}
                  spec={spec}
                  value={params[k]}
                  onChange={(v) => onChange({ ...params, [k]: v })}
                  tone={i % 2 === 0 ? "chrome" : "obsidian"}
                  size={coarse ? 64 : compact ? 40 : 52}
                />
                <label htmlFor={id} className="text-center text-[12px] leading-tight text-foreground">
                  {m.label}
                </label>
                <output htmlFor={id} className="mono tabular text-[11px] text-muted-strong">
                  {formatValue(k, params[k])}
                </output>
                <div id={`${id}-hint`} className="lf-hint text-center text-[11px] leading-snug">
                  {m.hint}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="lf-slider-stack flex flex-col">
          {CONTROL_KEYS.map((k: ParamKey) => {
            const m = PARAM_META[k];
            const id = `${uid}-${k}`;
            return (
              <div key={k} className="lf-row">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor={id} className="text-[13px] text-foreground">
                    {m.label}
                  </label>
                  <output htmlFor={id} className="mono tabular text-[12px] text-muted-strong">
                    {formatValue(k, params[k])}
                  </output>
                </div>
                <input
                  id={id}
                  type="range"
                  className="lf-range mt-2 w-full"
                  min={m.min}
                  max={m.max}
                  step={m.step}
                  value={params[k]}
                  aria-describedby={`${id}-hint`}
                  style={{ "--lf-fill": `${((params[k] - m.min) / (m.max - m.min)) * 100}%` } as CSSProperties}
                  onChange={(e) => onChange({ ...params, [k]: Number(e.target.value) })}
                />
                <div id={`${id}-hint`} className="lf-hint mt-1 text-[11px]">
                  {m.hint}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
