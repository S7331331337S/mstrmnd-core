"use client";

import { useId, type CSSProperties } from "react";
import { PARAM_KEYS, PARAM_META, PRESETS, matchPreset, type LightFieldParams, type ParamKey } from "@/lib/lab/light-field-params";

type Props = {
  params: LightFieldParams;
  onChange: (next: LightFieldParams) => void;
};

/** Labeled, keyboard-operable sliders and preset buttons. Focus rings come from `.lf-*` rules in light-field.css. */
export function LightFieldControls({ params, onChange }: Props) {
  const uid = useId();
  const active = matchPreset(params);
  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-labelledby={`${uid}-presets`}>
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
      <div className="flex flex-col gap-4">
        {PARAM_KEYS.map((k: ParamKey) => {
          const m = PARAM_META[k];
          const id = `${uid}-${k}`;
          return (
            <div key={k} className="lf-row">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={id} className="text-[13px] text-foreground">
                  {m.label}
                </label>
                <output htmlFor={id} className="mono tabular text-[12px] text-muted-strong">
                  {params[k].toFixed(2)}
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
              <div id={`${id}-hint`} className="mt-1 text-[11px] text-muted">
                {m.hint}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
