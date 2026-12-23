import type { Metadata } from "next";
import { WaveStudio } from "./wave-studio";
import "./wave-studio.css";

export const metadata: Metadata = {
  title: "Liquid-Mercury Wave Tank · MSTRMND design lab",
  description:
    "A contained liquid-mercury wave tank with Ripple (2D solver) and Swell (5.97 KB ocean.wasm SIMD) modes, tuned with four hardware knobs.",
};

export default function WaveStudioPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · tactile surface</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-foreground">Drop a pulse. Or drive the mercury with ocean.wasm.</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        A framed wave tank of still liquid mercury. In Ripple mode, tap to drop a pulse that reflects and settles to stillness. Switch to
        Swell to lazy-load and SHA-256-verify the 5.97 KB ocean.wasm SIMD cascade solver. Four knobs tune wave energy, damping, specular
        highlights and edge fringe.
      </p>
      <WaveStudio />
    </main>
  );
}
