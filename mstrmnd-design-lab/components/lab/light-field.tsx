"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import { chromeFieldGlsl, chromeFieldWgsl, chromeFieldShaderParams, resolveChromeField } from "@/chrome-field/chrome-field-source";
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
 * runtime. Defaults match CHROME_FIELD_DEFAULTS (dispersion 0, anchor 0) so
 * the mercury fills the hero, including behind the headline.
 */
export function LightField({ params, className = "", onMode, onBackend }: Props) {
  const reducedMotion = usePrefersReducedMotion();
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const failed = status.state === "error";
  // The shared field takes its knobs as live uniforms (same wiring as ChromeField):
  // declare the param list once, bake first-paint values into it, and push later
  // changes through `values` so a knob sweep never recompiles or remounts the iframe.
  const resolved = resolveChromeField({ ...params, anchor: 0, mark: 0 });
  const initial = useRef(resolved);
  const shaderParams = useMemo(() => chromeFieldShaderParams(initial.current), []);
  const wgsl = useMemo(() => chromeFieldWgsl(), []);
  const glsl = useMemo(() => chromeFieldGlsl(), []);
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
          params={shaderParams}
          values={resolved}
          paused={false}
          fill
          onStatus={(st) => {
            if (st.state === "error") console.error("[LightField] shader failed, showing the still", st.error);
            setStatus(st);
          }}
          label="Liquid chrome field"
          className={`absolute inset-0 h-full w-full ${ready ? "" : "pointer-events-none opacity-0"}`}
        />
      )}
    </div>
  );
}
