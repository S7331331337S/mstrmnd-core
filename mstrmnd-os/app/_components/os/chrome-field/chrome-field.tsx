"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import { chromeFieldGlsl, chromeFieldWgsl, type ChromeFieldOptions } from "./chrome-field-source";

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
 * Liquid-chrome hero (monochrome mercury on black), rendered through the shared
 * show_shader runtime (`lib/shader` + `ShaderCanvas`): WebGPU when the device has
 * it, otherwise the handwritten WebGL2 path. A pre-rendered still of the same
 * scene sits underneath for first paint, when WebGL is missing, and as the
 * static `prefers-reduced-motion` fallback. The iframe already caps FPS/DPR and
 * pauses off-screen or in a hidden tab.
 */
export function ChromeField({
  className = "",
  pointer = true,
  blobs,
  viscosity,
  speed,
  specular,
  dispersion,
  anchor,
  mark,
}: { className?: string; pointer?: boolean } & ChromeFieldOptions) {
  const reducedMotion = usePrefersReducedMotion();
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const failed = status.state === "error";
  const wgsl = useMemo(
    () => chromeFieldWgsl({ blobs, viscosity, speed, specular, dispersion, anchor, mark }),
    [blobs, viscosity, speed, specular, dispersion, anchor, mark],
  );
  const glsl = useMemo(
    () => chromeFieldGlsl({ blobs, viscosity, speed, specular, dispersion, anchor, mark }),
    [blobs, viscosity, speed, specular, dispersion, anchor, mark],
  );
  const ready = status.state === "ready" && !failed && !reducedMotion;
  // Don't emit `relative` when the caller asked for `absolute`/`fixed`: Tailwind
  // source order (not class order) would keep `relative` and collapse the box.
  const positioned = /\b(?:absolute|fixed|sticky)\b/.test(className);
  const still = (anchor ?? 0) > 0.2 ? "/chrome/field-right.webp" : "/chrome/field.webp";

  return (
    <div className={`${positioned ? "" : "relative "}overflow-hidden bg-background ${className}`} aria-hidden>
      <div className="chrome-still absolute inset-0" style={{ backgroundImage: `url(${still})` }} />
      {!reducedMotion && (
        <ShaderCanvas
          wgsl={wgsl}
          glsl={glsl}
          uniforms={{ time: true, resolution: true, mouse: pointer }}
          paused={false}
          fill
          // Full-viewport raymarch: render at half CSS resolution and let the browser
          // upscale. The soft liquid surface hides it; DPR 2 cost ~16x the pixels.
          maxDpr={0.5}
          onStatus={setStatus}
          label="Liquid chrome field"
          className={`absolute inset-0 h-full w-full ${ready ? "" : "pointer-events-none opacity-0"}`}
        />
      )}
    </div>
  );
}
