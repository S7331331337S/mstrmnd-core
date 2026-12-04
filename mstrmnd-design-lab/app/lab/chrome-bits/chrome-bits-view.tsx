"use client";

import { useEffect, useRef, useState } from "react";
import { MetallicPaint, ReflectiveCard, SpotlightCard } from "@/app/_components/bits";

const FEATURES = [
  {
    kicker: "01",
    title: "Close the room",
    body: "A first meeting that looks like the finished product, not a slide deck.",
  },
  {
    kicker: "02",
    title: "Ship the storefront",
    body: "Commerce that already feels like the brand when a buyer lands.",
  },
  {
    kicker: "03",
    title: "Tune it live",
    body: "Hardware knobs for the people who adjust the look in the room.",
  },
  {
    kicker: "04",
    title: "One language, every surface",
    body: "The OS, the Alliance app, and this lab share the same system.",
  },
  {
    kicker: "05",
    title: "Hand over their brand",
    body: "Leave them the brand files and source we wrote for their product, and keep moving.",
  },
  {
    kicker: "06",
    title: "Preview before you merge",
    body: "Every experiment ships as a preview, never straight to production.",
  },
] as const;

function useOffscreenPause() {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let inView = false;
    const sync = () => setPaused(document.hidden || !inView);

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting && entry.intersectionRatio >= 0.12;
        sync();
      },
      { threshold: [0, 0.12, 0.25] },
    );
    io.observe(el);

    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return { ref, paused };
}

export function ChromeBitsView() {
  const hero = useOffscreenPause();

  return (
    <main className="mx-auto max-w-6xl px-5 sm:px-8 pb-24 pt-12">
      <p className="mono text-[12px] uppercase tracking-[0.22em] text-muted-strong">Design lab · Chrome Bits</p>

      <section aria-labelledby="chrome-bits-hero" className="mt-8">
        <h1 id="chrome-bits-hero" className="sr-only">
          MSTRMND
        </h1>
        <div
          ref={hero.ref}
          className="relative h-[min(52vh,520px)] min-h-[260px] w-full overflow-hidden border border-line-strong bg-background"
        >
          <MetallicPaint
            imageSrc="/brand/mstrmnd-wordmark.svg"
            color="#ffffff"
            backgroundColor="transparent"
            dispersion={0}
            softness={0.08}
            density={2.2}
            distortion={0.05}
            edgeBend={0.7}
            speed={0.7}
            scale={0.72}
            mouseTilt={0.45}
            intro
            paused={hero.paused}
            className="h-full w-full"
            style={{ width: "100%", height: "100%" }}
          />
        </div>
        <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-muted">
          A first look you can put in front of a client. The wordmark, the feature cards, and a member badge — ready to
          demo, in the same language as the OS.
        </p>
      </section>

      <section aria-labelledby="chrome-bits-features" className="mt-20">
        <p className="mono text-[12px] uppercase tracking-[0.22em] text-muted-strong">Features</p>
        <h2 id="chrome-bits-features" className="mt-3 text-2xl font-medium tracking-tight text-foreground">
          What this is for
        </h2>
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((item) => (
            <SpotlightCard
              key={item.kicker}
              theme="dark"
              spotlightColor="#f2f2f2"
              intensity={0.18}
              borderGlow={0.45}
              flare={false}
              className="min-h-[200px] p-6"
            >
              <p className="mono text-[11px] uppercase tracking-[0.2em] text-muted-strong">{item.kicker}</p>
              <h3 className="mt-4 text-[16px] font-medium text-foreground">{item.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">{item.body}</p>
            </SpotlightCard>
          ))}
        </div>
      </section>

      <section aria-labelledby="chrome-bits-badge" className="mt-20">
        <p className="mono text-[12px] uppercase tracking-[0.22em] text-muted-strong">Credential</p>
        <h2 id="chrome-bits-badge" className="mt-3 text-2xl font-medium tracking-tight text-foreground">
          A badge that holds up in the room
        </h2>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">
          Put a member card on the table without leaving the demo. It tilts with the pointer and reflects a studio loop
          already in the lab — the camera stays off.
        </p>
        <div className="mt-10 flex justify-center">
          <ReflectiveCard
            name="Steele B"
            role="Alliance lead"
            badge="Member"
            status="Live"
            statusColor="#d8d8d8"
            idLabel="ALLIANCE"
            idValue="MSTRMND-01"
            theme="dark"
            webcam={false}
            videoSrc="/chrome/studio-loop.mp4"
            tint="#ffffff"
            grayscale={1}
            metalness={1}
            roughness={0.28}
            shine={1}
            glare={0.7}
            radius={0}
            width={360}
            height={220}
          />
        </div>
      </section>
    </main>
  );
}
