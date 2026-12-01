"use client";

import { useId, useState, type ReactNode } from "react";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Knob } from "./knob";
import { PrismColorPicker } from "@/app/design-layer";
import {
  coerceValues,
  defaultValues,
  formatNumber,
  isDefault,
  snap,
  stepOf,
  type ControlSpec,
  type ControlValue,
  type ControlValues,
} from "@/lib/controls";

/**
 * Reusable tweak panel (Leva / Tweakpane style): sliders, toggles, choices
 * and colors from one `ControlSpec[]`. Built on the UI SDK Slider and Switch
 * (headless, App Router ready, already in the stack) and styled with the
 * chrome and prism tokens, so it adds no dependency and no second look.
 *
 * Controlled: pass `values` and `onChange`. Every change is snapped and
 * clamped to the spec before it leaves the panel.
 */
export function ControlPanel({
  title,
  controls,
  values,
  onChange,
  onReset,
  footer,
  compact = false,
  variant = "slider",
  className = "",
}: {
  title?: string;
  controls: readonly ControlSpec[];
  values: ControlValues;
  onChange: (next: ControlValues, changedKey: string) => void;
  /** Defaults to restoring each control's declared value. */
  onReset?: () => void;
  footer?: ReactNode;
  compact?: boolean;
  /** `hardware` turns number controls into tactile rotary knobs; everything else is unchanged. */
  variant?: "slider" | "hardware";
  className?: string;
}) {
  const current = coerceValues(controls, values);
  const dirty = !isDefault(controls, current);
  const hardware = variant === "hardware";
  const set = (key: string, value: ControlValue) => onChange(coerceValues(controls, { ...current, [key]: value }), key);

  return (
    <section
      aria-label={title ?? "Controls"}
      data-control-panel
      className={`border border-line bg-surface ${hardware ? "loop-ring" : ""} ${className}`}
    >
      {(title || dirty) && (
        <header className="flex h-9 items-center justify-between gap-3 border-b border-line px-3">
          <span className="label-grid">{title ?? "Controls"}</span>
          <button
            type="button"
            disabled={!dirty}
            onClick={() => (onReset ? onReset() : onChange(defaultValues(controls), "*"))}
            className="label hover:!text-foreground disabled:opacity-30"
          >
            Reset
          </button>
        </header>
      )}
      <ul className={`${hardware ? "grid grid-cols-2" : "flex flex-col"} ${compact ? "gap-3 p-3" : "gap-4 p-4"}`}>
        {controls.map((c) => (
          <li key={c.key} data-control={c.key} className={hardware && c.type !== "number" ? "col-span-full" : undefined}>
            {hardware && c.type === "number" ? (
              <KnobCell spec={c} value={current[c.key] as number} onChange={(v) => set(c.key, v)} tone={knobTone(controls, c.key)} />
            ) : (
              <Row spec={c} value={current[c.key]} onChange={(v) => set(c.key, v)} />
            )}
          </li>
        ))}
      </ul>
      {footer && <div className="border-t border-line px-3 py-2.5">{footer}</div>}
    </section>
  );
}

function Row({ spec, value, onChange }: { spec: ControlSpec; value: ControlValue; onChange: (v: ControlValue) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[12.5px] text-muted-strong">
          {spec.label}
        </label>
        <Readout spec={spec} value={value} />
      </div>
      {spec.type === "number" && <NumberRow id={id} spec={spec} value={value as number} onChange={onChange} />}
      {spec.type === "toggle" && (
        <Switch
          id={id}
          checked={value as boolean}
          onCheckedChange={(v) => onChange(v)}
          aria-label={spec.label}
          className="group relative h-5 w-9 shrink-0 self-start border border-line-strong bg-background transition-colors data-checked:border-foreground/60 data-checked:bg-surface-3"
        >
          <SwitchThumb className="absolute left-0.5 top-0.5 h-3.5 w-3.5 bg-faint transition-transform duration-150 group-data-checked:translate-x-4 group-data-checked:bg-foreground" />
        </Switch>
      )}
      {spec.type === "select" && (
        <div role="radiogroup" aria-label={spec.label} className="flex flex-wrap gap-px border border-line bg-line">
          {spec.options.map((o) => {
            const on = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(o.value)}
                className={`mono h-7 flex-1 px-2 text-[11.5px] transition-colors ${on ? "bg-surface-3 text-foreground" : "bg-surface text-muted hover:text-foreground"}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
      {spec.type === "color" && <ColorRow id={id} spec={spec} value={value as string} onChange={onChange} />}
      {spec.hint && <p className="text-[11.5px] leading-snug text-faint">{spec.hint}</p>}
    </div>
  );
}

function Readout({ spec, value }: { spec: ControlSpec; value: ControlValue }) {
  if (spec.type === "number") return <output className="mono tabular text-[11.5px] text-foreground">{formatNumber(spec, value as number)}</output>;
  if (spec.type === "toggle") return <span className="mono text-[11.5px] text-muted">{value ? "on" : "off"}</span>;
  if (spec.type === "color") return <span className="mono tabular text-[11.5px] text-muted">{String(value)}</span>;
  return null;
}

function NumberRow({
  id,
  spec,
  value,
  onChange,
}: {
  id: string;
  spec: Extract<ControlSpec, { type: "number" }>;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <Slider
      value={value}
      min={spec.min}
      max={spec.max}
      step={stepOf(spec)}
      onValueChange={(v) => onChange(snap(spec, Array.isArray(v) ? v[0] : v))}
      className="relative flex h-6 w-full touch-none select-none items-center"
    >
      <SliderControl className="relative flex h-6 w-full items-center">
        <SliderTrack className="relative h-[3px] w-full bg-line-strong">
          <SliderIndicator className="absolute inset-y-0 left-0 bg-[color:var(--chrome-mid)]" />
        </SliderTrack>
        <SliderThumb
          index={0}
          id={id}
          aria-label={spec.label}
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 border border-foreground bg-background outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--chrome-mid)] data-[dragging]:bg-foreground"
        />
      </SliderControl>
    </Slider>
  );
}

function ColorRow({ id, spec, value, onChange }: { id: string; spec: Extract<ControlSpec, { type: "color" }>; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <button
        id={id}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-2 self-start border border-line-strong px-2 text-[12px] text-muted hover:text-foreground"
      >
        <span className="h-4 w-4 border border-line-strong" style={{ background: value }} />
        {open ? "Close" : "Pick"}
      </button>
      {open && <PrismColorPicker value={value} onValueChange={(v) => onChange(v)} label={spec.label} />}
    </div>
  );
}

/** Alternate chrome and obsidian caps across the number controls, like a mixed hardware panel. */
function knobTone(controls: readonly ControlSpec[], key: string): "chrome" | "obsidian" {
  const numbers = controls.filter((c) => c.type === "number");
  return numbers.findIndex((c) => c.key === key) % 2 === 0 ? "chrome" : "obsidian";
}

function KnobCell({
  spec,
  value,
  onChange,
  tone,
}: {
  spec: Extract<ControlSpec, { type: "number" }>;
  value: number;
  onChange: (v: number) => void;
  tone: "chrome" | "obsidian";
}) {
  const id = useId();
  return (
    <div className="flex flex-col items-center gap-1">
      <Knob id={id} spec={spec} value={value} onChange={onChange} tone={tone} />
      <span className="text-[12px] text-muted-strong">{spec.label}</span>
      <output className="mono tabular text-[11.5px] text-foreground">{formatNumber(spec, value)}</output>
      {spec.hint && <p className="text-center text-[11px] leading-snug text-faint">{spec.hint}</p>}
    </div>
  );
}
