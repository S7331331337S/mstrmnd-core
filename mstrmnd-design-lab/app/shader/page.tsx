"use client";

import { useState } from "react";
import { ChromeField } from "@/chrome-field";

export default function ShaderPage() {
  const [film, setFilm] = useState(1.85);
  const [speed, setSpeed] = useState(1);
  const [pointer, setPointer] = useState(true);

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">Hero shader</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        One field, three paths: the shared <span className="mono text-muted-strong">show_shader</span> runtime
        (WebGPU, then handwritten WebGL2), and a CSS oil-slick when WebGL is missing or{" "}
        <span className="mono text-muted-strong">prefers-reduced-motion</span> is on. Capped at 30 fps and 2× DPR, paused off-screen.
      </p>
      <div className="relative mt-8 h-[58vh] min-h-[360px] overflow-hidden border border-line-strong">
        <ChromeField key={`${film}-${speed}-${pointer}`} className="h-full w-full" film={film} speed={speed} pointer={pointer} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/80 to-transparent" />
      </div>
      <div className="mt-6 grid gap-5 sm:grid-cols-3">
        <label className="prism-card p-4">
          <div className="flex items-center justify-between text-[12px] text-muted">
            Film <span className="mono tabular text-foreground">{film.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={2.4}
            step={0.05}
            value={film}
            onChange={(e) => setFilm(Number(e.target.value))}
            className="mt-3 w-full accent-[var(--signal)]"
          />
        </label>
        <label className="prism-card p-4">
          <div className="flex items-center justify-between text-[12px] text-muted">
            Speed <span className="mono tabular text-foreground">{speed.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={2.5}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="mt-3 w-full accent-[var(--signal)]"
          />
        </label>
        <button
          type="button"
          onClick={() => setPointer((v) => !v)}
          className="prism-card pressable p-4 text-left"
        >
          <div className="text-[12px] text-muted">Pointer</div>
          <div className="mt-2 text-[15px] text-foreground">{pointer ? "Tracking" : "Parked"}</div>
        </button>
      </div>
    </main>
  );
}
