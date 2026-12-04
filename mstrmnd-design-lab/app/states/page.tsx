"use client";

import { useState } from "react";
import { ChromeButton, ThemeToggle } from "@/design-layer";

function pendingClick() {
  return new Promise<void>((resolve) => setTimeout(resolve, 1800));
}

export default function StatesPage() {
  const [selected, setSelected] = useState(true);
  const [on, setOn] = useState(false);

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="text-2xl font-medium tracking-tight">Interaction states</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        Hover for the silver sheen, press for a 0.98 scale, tab for the mint-and-silver focus ring. Transitions are 160ms.
        Disabled stays visible and, on the UI SDK button, remains focusable.
      </p>

      <section className="mt-8">
        <h2 className="text-sm uppercase tracking-[0.16em] text-muted-strong">ChromeButton</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ChromeButton type="button">Hover / press me</ChromeButton>
          <ChromeButton type="button" onClick={pendingClick}>
            Loading (click)
          </ChromeButton>
          <ChromeButton type="button" disabled>
            Disabled
          </ChromeButton>
          <a href="#focus" className="link-signal text-sm">
            Signal link
          </a>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm uppercase tracking-[0.16em] text-muted-strong">Icon, toggle, chip, nav</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ThemeToggle pressed={on} onPressedChange={setOn} label="Toggle theme sample">
            <span className="text-[11px]">{on ? "ON" : "OFF"}</span>
          </ThemeToggle>
          <button type="button" className="icon-btn pressable grid h-8 w-8 text-[13px]" aria-label="Icon">
            ✦
          </button>
          <button
            type="button"
            className="chip pressable" data-selected={selected || undefined}
            onClick={() => setSelected((v) => !v)}
          >
            {selected ? "Selected chip" : "Idle chip"}
          </button>
          <a href="#nav" className="nav-item px-3 py-1.5 text-sm text-muted">
            Nav item
          </a>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm uppercase tracking-[0.16em] text-muted-strong">Cards, fields, streaming</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <button type="button" className="prism-card pressable p-5 text-left">
            <div className="text-[15px] text-foreground">Pressable prism card</div>
            <p className="mt-1 text-[13px] text-muted">Hover for the bright silver edge, press to feel the scale.</p>
          </button>
          <div className="prism-card p-5">
            <label className="block text-[12px] text-muted-strong">Email</label>
            <input
              defaultValue="steele@mstrmnd.dev"
              className="mt-2 h-10 w-full border border-line-strong bg-surface px-3 text-sm outline-none"
            />
            <p className="mt-2 text-[12px] text-muted">Focus the field to see the silver hairline and mint ring.</p>
          </div>
          <div className="prism-card p-5">
            <div className="flex items-center gap-2 text-[13px] text-foreground">
              <span className="sweep inline-block h-1.5 w-16" /> Streaming
            </div>
            <p className="mt-2 text-[13px] text-muted">Sweep is a silver hairline on active generation.</p>
          </div>
          <button type="button" className="dispersion-edge prism-card pressable p-5 text-left">
            <div className="text-[15px] text-foreground">Dispersion edge</div>
            <p className="mt-1 text-[13px] text-muted">Hover for a faint spectral fringe on the edge, nothing at rest.</p>
          </button>
          <div className="reading-surface border border-line p-5">
            <div className="text-[15px] text-foreground">Reading surface</div>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              Chat transcripts stay calm — no rainbow fill behind messages, AA contrast on every line.
            </p>
          </div>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-sm uppercase tracking-[0.16em] text-muted-strong">Seamless loops</h2>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">
          Live edges use a closed conic (last stop equals the first) spun with CSS{" "}
          <span className="mono text-muted-strong">--angle</span>. Frozen when motion is reduced.
        </p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="loop-ring prism-card p-5">
            <div className="text-[15px] text-foreground">Live card ring</div>
            <p className="mt-1 text-[13px] text-muted">The spectrum border turns a full circle with no join.</p>
          </div>
          <div className="prism-card p-5">
            <div className="text-[15px] text-foreground">Closed linear sweep</div>
            <div className="loop-linear mt-3 h-2 w-full" />
          </div>
        </div>
      </section>
    </main>
  );
}
