"use client";

import { useState } from "react";
import { ChromeField, CHROME_FIELD_DEFAULTS } from "@/chrome-field";

type Knob = { key: "blobs" | "viscosity" | "speed" | "specular" | "dispersion"; label: string; min: number; max: number; step: number; hint: string };

const KNOBS: Knob[] = [
  { key: "blobs", label: "Blob count", min: 2, max: 12, step: 1, hint: "Metaballs on two crossing strands" },
  { key: "viscosity", label: "Viscosity", min: 0, max: 1, step: 0.01, hint: "Merge radius and flow speed" },
  { key: "speed", label: "Speed", min: 0.1, max: 3, step: 0.05, hint: "Time scale" },
  { key: "specular", label: "Specular", min: 0, max: 2, step: 0.05, hint: "Sharp point highlights" },
  { key: "dispersion", label: "Dispersion", min: 0, max: 1, step: 0.01, hint: "Chromatic fringe at specular edges" },
];

type Values = Record<Knob["key"], number>;

/** A range input that shows the draft while dragging and commits on release (each commit remounts the shader). */
function KnobInput({ knob, value, onCommit }: { knob: Knob; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="prism-card block p-4">
      <div className="flex items-center justify-between text-[12px] text-muted">
        {knob.label}
        <span className="mono tabular text-foreground">{knob.step >= 1 ? shown : shown.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={knob.min}
        max={knob.max}
        step={knob.step}
        value={shown}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="mt-3 w-full accent-[var(--signal)]"
        aria-label={knob.label}
      />
      <p className="mt-2 text-[11px] text-faint">{knob.hint}</p>
    </label>
  );
}

export default function ShaderPage() {
  const [v, setV] = useState<Values>({
    blobs: CHROME_FIELD_DEFAULTS.blobs,
    viscosity: CHROME_FIELD_DEFAULTS.viscosity,
    speed: CHROME_FIELD_DEFAULTS.speed,
    specular: CHROME_FIELD_DEFAULTS.specular,
    // Pinned to 0.45 (faint fringe) rather than CHROME_FIELD_DEFAULTS.dispersion:
    // main rewrote chrome-field-source.ts to live uniforms with the default
    // still 0, and the landing branch is based on the older base. The copy
    // below says dispersion is on by default, so the knob must start there.
    // The shared default is reconciled separately.
    dispersion: 0.45,
  });
  const [pointer, setPointer] = useState(true);
  const [coalesce, setCoalesce] = useState(false);
  const key = `${Object.values(v).join("-")}-${pointer}-${coalesce}`;

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">Liquid chrome hero</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        Liquid chrome on black: sphere-traced smooth-union metaballs, a fake studio HDRI, Fresnel mirror shading and sharp speculars,
        with a faint chromatic fringe at the specular edges (dispersion on by default — turn it to 0 for pure monochrome).
        It runs on the shared <span className="mono text-muted-strong">show_shader</span> runtime (WebGPU, then handwritten WebGL2),
        capped at 30 fps and 2× DPR and paused off-screen. With <span className="mono text-muted-strong">prefers-reduced-motion</span> or
        no WebGL it shows a static chrome still. Move the pointer to drag a droplet through it.
      </p>
      <div className="relative mt-8 h-[62vh] min-h-[380px] overflow-hidden border border-line-strong">
        <ChromeField
          key={key}
          className="h-full w-full"
          blobs={v.blobs}
          viscosity={v.viscosity}
          speed={v.speed}
          specular={v.specular}
          dispersion={v.dispersion}
          mark={coalesce ? 1 : 0}
          pointer={pointer}
        />
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {KNOBS.map((k) => (
          <KnobInput key={k.key} knob={k} value={v[k.key]} onCommit={(n) => setV((s) => ({ ...s, [k.key]: n }))} />
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <button type="button" onClick={() => setPointer((p) => !p)} className="prism-card pressable p-4 text-left">
          <div className="text-[12px] text-muted">Pointer</div>
          <div className="mt-2 text-[15px] text-foreground">{pointer ? "Tracking" : "Parked"}</div>
        </button>
        <button type="button" onClick={() => setCoalesce((c) => !c)} className="prism-card pressable p-4 text-left" aria-pressed={coalesce}>
          <div className="text-[12px] text-muted">Coalesce into the MSTRMND mark</div>
          <div className="mt-2 text-[15px] text-foreground">
            {coalesce ? "On — the liquid fuses into the M after ~3 s and settles" : "Off — free-flowing"}
          </div>
        </button>
      </div>
    </main>
  );
}
