"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import { chromeFieldGlsl, chromeFieldWgsl } from "./chrome-field-source";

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
 * Liquid-chrome hero, rendered through the shared show_shader runtime
 * (`lib/shader` + `ShaderCanvas`): WebGPU when the device has it, otherwise
 * the handwritten WebGL2 path, with a CSS oil-slick fallback when WebGL is
 * missing or the user prefers reduced motion. The iframe already caps FPS/DPR
 * and pauses off-screen or in a hidden tab.
 */
export function ChromeField({
  className = "",
  pointer = true,
  film = 1.85,
  speed = 1,
}: {
  className?: string;
  pointer?: boolean;
  film?: number;
  speed?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const failed = status.state === "error";
  const wgsl = useMemo(() => chromeFieldWgsl(film, speed), [film, speed]);
  const glsl = useMemo(() => chromeFieldGlsl(film, speed), [film, speed]);
  const ready = status.state === "ready" && !failed && !reducedMotion;

  // Don't emit `relative` when the caller asked for `absolute`/`fixed`:
  // Tailwind source order (not class string order) would otherwise keep
  // `relative`, collapse the box, and hide the field (zero height).
  const positioned = /\b(?:absolute|fixed|sticky)\b/.test(className);
  return (
    <div className={`${positioned ? "" : "relative "}overflow-hidden bg-background ${className}`} aria-hidden>
      <div className="oil-slick absolute inset-0" />
      {!reducedMotion && (
        <ShaderCanvas
          wgsl={wgsl}
          glsl={glsl}
          uniforms={{ time: true, resolution: true, mouse: pointer }}
          paused={false}
          fill
          onStatus={setStatus}
          label="Liquid chrome field"
          className={`absolute inset-0 h-full w-full ${ready ? "" : "pointer-events-none opacity-0"}`}
        />
      )}
    </div>
  );
}
