"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ChromeFieldHandle, ChromeFieldPointer } from "./types";

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/**
 * Lazy liquid-chrome hero. CSS oil-slick is the first paint and the fallback
 * when WebGL is missing or the user prefers reduced motion. The shader is
 * imported only on the client, capped at 24fps / 1.5x DPR, and paused when
 * off-screen or the tab is hidden so it never contends with the chat UI.
 */
export function ChromeField({
  className = "",
  pointer = true,
}: {
  className?: string;
  pointer?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [fallbackOnly, setFallbackOnly] = useState(false);
  const showCanvas = !reducedMotion && !fallbackOnly;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;

    const pointerState: ChromeFieldPointer = { x: 0.62, y: 0.38 };
    const getPointer = () => pointerState;

    const onPointer = (event: PointerEvent) => {
      const host = hostRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      pointerState.x = (event.clientX - rect.left) / rect.width;
      pointerState.y = (event.clientY - rect.top) / rect.height;
    };
    if (pointer) {
      window.addEventListener("pointermove", onPointer, { passive: true });
    }

    let cancelled = false;
    let handle: ChromeFieldHandle | undefined;
    let visible = true;

    const sync = () => {
      if (!handle) return;
      if (document.hidden || !visible) handle.pause();
      else handle.resume();
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        sync();
      },
      { threshold: 0.05 },
    );
    io.observe(canvas);
    document.addEventListener("visibilitychange", sync);

    const start = async () => {
      try {
        const { createWebGpuChromeField } = await import("./chrome-field-webgpu");
        const gpu = await createWebGpuChromeField(canvas, getPointer);
        if (cancelled) {
          gpu.dispose();
          return;
        }
        handle = gpu;
        sync();
        return;
      } catch {
        // Cloud browsers and many laptops still lack WebGPU.
      }
      if (cancelled) return;
      try {
        const { createWebGlChromeField } = await import("./chrome-field-webgl");
        handle = createWebGlChromeField(canvas, getPointer);
        sync();
      } catch {
        if (!cancelled) setFallbackOnly(true);
      }
    };

    void start();

    return () => {
      cancelled = true;
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
      if (pointer) window.removeEventListener("pointermove", onPointer);
      handle?.dispose();
    };
  }, [pointer, reducedMotion]);

  return (
    <div
      ref={hostRef}
      className={`oil-slick pointer-events-none overflow-hidden ${className}`}
      aria-hidden
    >
      {showCanvas && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />}
    </div>
  );
}
