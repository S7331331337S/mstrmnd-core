"use client";

import { useEffect, useRef, useState } from "react";
import { MetallicPaint } from "@/app/_components/bits";
import { useExperience } from "@/app/_components/experience/experience-store";

export function SiteFooter() {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(true);
  const vivid = useExperience() === "vivid";

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let inView = false;
    const sync = () => setPaused(document.hidden || !inView);

    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        sync();
      },
      { threshold: [0, 0.12] },
    );
    io.observe(el);

    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return (
    <footer className="border-t border-line bg-background">
      <div className="spectrum-rail h-px w-full" aria-hidden />
      <div ref={ref} className="relative h-[min(36vh,320px)] min-h-[180px] w-full overflow-hidden">
        <MetallicPaint
          imageSrc="/brand/mstrmnd-wordmark.svg"
          color="#ffffff"
          backgroundColor="transparent"
          dispersion={vivid ? 0.6 : 0}
          softness={0.08}
          density={2.2}
          distortion={0.05}
          edgeBend={0.7}
          speed={0.7}
          scale={0.72}
          mouseTilt={0.45}
          intro
          paused={paused}
          className="h-full w-full"
          style={{ width: "100%", height: "100%" }}
        />
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 pb-6 sm:px-8">
        <p className="mono text-[12px] uppercase tracking-[0.22em] text-muted-strong">MSTRMND</p>
        <p className="mono text-[12px] tracking-[0.12em] text-muted">mstrmnd.dev</p>
      </div>
    </footer>
  );
}
