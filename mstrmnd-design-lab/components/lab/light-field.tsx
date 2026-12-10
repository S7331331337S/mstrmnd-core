"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import { chromeFieldGlsl, chromeFieldWgsl } from "@/chrome-field/chrome-field-source";
import type { LightFieldParams } from "@/lib/lab/light-field-params";

export type LightFieldMode = "animated" | "static" | "fallback";

type Props = {
  params: LightFieldParams;
  className?: string;
  onMode?: (mode: LightFieldMode) => void;
  onBackend?: (backend: "webgpu" | "webgl2" | null) => void;
};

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
 * The same liquid-chrome field as /shader and the core hero, via the shared
 * ChromeField shader (`chromeFieldWgsl` / `chromeFieldGlsl`) and ShaderCanvas
 * runtime. Defaults match CHROME_FIELD_DEFAULTS (dispersion 0.45, anchor 0) so
 * the mercury fills the hero, including behind the headline.
 */
export function LightField({ params, className = "", onMode, onBackend }: Props) {
  const reducedMotion = usePrefersReducedMotion();
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const failed = status.state === "error";
  const options = { ...params, anchor: 0, mark: 0 };
  const wgsl = useMemo(() => chromeFieldWgsl(options), [params.blobs, params.viscosity, params.speed, params.specular, params.dispersion]);
  const glsl = useMemo(() => chromeFieldGlsl(options), [params.blobs, params.viscosity, params.speed, params.specular, params.dispersion]);
  const ready = status.state === "ready" && !failed && !reducedMotion;
  const positioned = /\b(?:absolute|fixed|sticky)\b/.test(className);

  const mode: LightFieldMode = reducedMotion ? "static" : failed ? "fallback" : "animated";

  useEffect(() => {
    onMode?.(mode);
    onBackend?.(status.state === "ready" ? status.backend : null);
  }, [mode, status, onMode, onBackend]);

  return (
    <div
      className={`${positioned ? "" : "relative "}overflow-hidden bg-background ${className}`}
      aria-hidden
      data-mode={reducedMotion ? "static" : failed ? "fallback" : status.state === "ready" ? "animated" : "loading"}
    >
      {/* Same official still the /shader field uses for first paint, reduced motion, and no-WebGL. */}
      <div className="chrome-still lf-fallback absolute inset-0" style={{ backgroundImage: "url(/chrome/field.webp)" }} />
      {!reducedMotion && (
        <ShaderCanvas
          wgsl={wgsl}
          glsl={glsl}
          uniforms={{ time: true, resolution: true, mouse: true }}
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
