"use client";

import { useEffect, useRef, useState } from "react";
import { MetallicPaint } from "@/app/_components/bits";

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

export interface ChromeWordmarkProps {
  imageSrc?: string;
  className?: string;
}

export function ChromeWordmark({ imageSrc = "/brand/mstrmnd-wordmark.svg", className = "" }: ChromeWordmarkProps) {
  const { ref, paused } = useOffscreenPause();

  return (
    <div
      ref={ref}
      className={`relative h-[min(52vh,520px)] min-h-[260px] w-full overflow-hidden border border-line-strong bg-background ${className}`}
    >
      <MetallicPaint
        imageSrc={imageSrc}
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
        paused={paused}
        className="h-full w-full"
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
}
