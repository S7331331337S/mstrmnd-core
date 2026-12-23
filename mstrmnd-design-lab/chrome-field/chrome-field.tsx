"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import type { ShaderRuntimeOptions } from "@/lib/shader/spec";
import {
  chromeFieldGlsl,
  chromeFieldWgsl,
  CHROME_FIELD_PARAMS,
  resolveChromeField,
  type ChromeFieldOptions,
} from "./chrome-field-source";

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
 *
 * Knob props are live uniforms on one compiled program. Changing a value posts
 * into the running iframe (`params` / `values`); the source, context, program
 * and buffers stay alive, so the field does not blank or remount mid-sweep.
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
  runtime,
}: { className?: string; pointer?: boolean; runtime?: ShaderRuntimeOptions } & ChromeFieldOptions) {
  const reducedMotion = usePrefersReducedMotion();
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const failed = status.state === "error";
  const resolved = resolveChromeField({ blobs, viscosity, speed, specular, dispersion, anchor, mark });
  // Bake the first-paint values into the srcdoc so the hero (e.g. anchor={0.35})
  // does not flash the defaults for a frame. The params list itself stays stable
  // for the life of the component; later updates go through `values` only.
  const initial = useRef(resolved);
  const params = useMemo(
    () => CHROME_FIELD_PARAMS.map((p) => ({ ...p, value: initial.current[p.key] })),
    [],
  );
  const wgsl = useMemo(() => chromeFieldWgsl(), []);
  const glsl = useMemo(() => chromeFieldGlsl(), []);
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
          params={params}
          values={resolved}
          paused={false}
          fill
          runtime={runtime}
          onStatus={setStatus}
          label="Liquid chrome field"
          className={`absolute inset-0 h-full w-full ${ready ? "" : "pointer-events-none opacity-0"}`}
        />
      )}
    </div>
  );
}
