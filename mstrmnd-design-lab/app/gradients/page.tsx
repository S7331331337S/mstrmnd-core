import { tokens } from "@/design-layer/tokens";
import { PeriodicLoop } from "./periodic-loop";

const DARK = Object.entries(tokens.dark) as [string, { oklch: string; hex: string }][];

export default function GradientsPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">OKLCH tokens & oil-slick</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        Hex is declared first, then <span className="mono text-muted-strong">oklch()</span> so supporting engines win.
        Spectrum stops share L = 0.74. Gradients interpolate <span className="mono text-muted-strong">in oklch increasing hue</span>.
        P3 raises chroma at the same lightness.
      </p>

      <h2 className="mt-10 text-sm uppercase tracking-[0.16em] text-muted-strong">Dark canvas</h2>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {DARK.map(([name, t]) => (
          <div key={name} className="overflow-hidden border border-line">
            <div className="h-16" style={{ background: t.hex }} />
            <div className="bg-surface p-2.5">
              <div className="text-[12px] text-foreground">{name}</div>
              <div className="mono tabular mt-1 text-[10px] text-muted">{t.hex}</div>
              <div className="mono mt-0.5 text-[10px] text-faint">{t.oklch}</div>
            </div>
          </div>
        ))}
      </div>

      <h2 className="mt-10 text-sm uppercase tracking-[0.16em] text-muted-strong">Equal-L spectrum</h2>
      <div className="mt-3 h-16 w-full border border-line" style={{ background: "var(--spectrum-linear)" }} />
      <div className="mt-3 grid grid-cols-5 gap-2">
        {tokens.spectrum.map((s, i) => (
          <div key={s.name} className="overflow-hidden border border-line">
            <div className="h-14" style={{ background: s.hex }} />
            <div className="bg-surface p-2">
              <div className="text-[12px] text-foreground">{s.name}</div>
              <div className="mono tabular text-[10px] text-muted">{s.hex}</div>
              <div className="mono text-[10px] text-faint">{s.oklch}</div>
              <div className="mono mt-1 text-[10px] text-faint">P3 {tokens.spectrumP3[i].oklch}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="oil-slick relative h-48 overflow-hidden border border-line-strong">
          <div className="absolute inset-0 bg-background/20" />
          <div className="relative p-5 text-sm text-foreground">Oil-slick surface</div>
        </div>
        <div className="relative h-48 overflow-hidden border border-line-strong" style={{ background: "var(--spectrum-conic)" }}>
          <div className="absolute inset-0 bg-background/45" />
          <div className="relative p-5 text-sm text-foreground">Conic spectrum</div>
        </div>
      </div>

      <h2 className="mt-10 text-sm uppercase tracking-[0.16em] text-muted-strong">Seamless loops</h2>
      <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">
        The last colour stop equals the first, so a full turn has no join. Conics spin a registered{" "}
        <span className="mono text-muted-strong">--angle</span> from 0deg to 360deg; linear ramps are two copies of a closed
        spectrum, 200% wide, panned one period. Motion is frozen when{" "}
        <span className="mono text-muted-strong">prefers-reduced-motion</span> is on.
      </p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="loop-conic relative h-48 overflow-hidden border border-line-strong">
          <div className="absolute inset-0 bg-background/45" />
          <div className="relative p-5 text-sm text-foreground">Spinning conic (closed)</div>
        </div>
        <div className="flex flex-col justify-between border border-line-strong bg-surface p-5">
          <div>
            <div className="text-sm text-foreground">Panning linear (closed)</div>
            <p className="mt-1 text-[12px] text-muted">End colour equals the start, so the loop does not jump.</p>
          </div>
          <div className="loop-linear mt-4 h-12 w-full border border-line" />
          <div className="loop-ring-box mt-4 h-16 w-full" />
        </div>
      </div>
      <div className="mt-4">
        <PeriodicLoop />
      </div>
    </main>
  );
}
