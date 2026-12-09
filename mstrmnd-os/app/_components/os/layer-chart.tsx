"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import type { ShaderParam } from "@/lib/shader/spec";

/**
 * Live-state layer chart (S13 reference: the vgpu shader chart — "THE YEAR
 * IN MODELS", speckled wavy layered bands). The operator pane renders live
 * system state as shader layers, not tables.
 *
 * The bands are driven by live data passed in as `values`: seven
 * normalised (0..1) day values, pushed to the shader as params without
 * recompiling. The canvas is opaque in both backends (see lib/shader/doc),
 * so the shader paints its own dark panel — a dark viz panel in both
 * themes, which matches the reference chart.
 *
 * Colours are the OS palette: silver bands, one mint series line, speckled
 * dots (the same dotted texture as the image-gen loading state, S14).
 * Honors prefers-reduced-motion by starting paused.
 */

const PARAM_KEYS = ["d0", "d1", "d2", "d3", "d4", "d5", "d6"] as const;

const WGSL = `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = uv.x;
  let t = u.time;
  var v = 0.0;
  v += u.d0 * exp(-pow((x - 0.0000) * 5.0, 2.0));
  v += u.d1 * exp(-pow((x - 0.1667) * 5.0, 2.0));
  v += u.d2 * exp(-pow((x - 0.3333) * 5.0, 2.0));
  v += u.d3 * exp(-pow((x - 0.5000) * 5.0, 2.0));
  v += u.d4 * exp(-pow((x - 0.6667) * 5.0, 2.0));
  v += u.d5 * exp(-pow((x - 0.8333) * 5.0, 2.0));
  v += u.d6 * exp(-pow((x - 1.0000) * 5.0, 2.0));
  v = clamp(v * 0.85, 0.0, 1.0);
  let wave = sin(x * 16.0 + t * 0.8) * 0.018 * (0.35 + v);
  let wave2 = sin(x * 29.0 - t * 0.6) * 0.012 * (0.35 + v);
  let top = 0.16 + 0.60 * v + wave;
  let mid = 0.16 + 0.42 * v + wave2;
  let y = uv.y;
  let cell = vec2f(floor(uv.x * 240.0), floor(uv.y * 130.0));
  let h = fract(sin(dot(cell, vec2f(127.1, 311.7))) * 43758.5453);
  let dots = step(0.93, h);
  let edge = smoothstep(0.0, 0.06, x) * (1.0 - smoothstep(0.94, 1.0, x));
  let inMain = step(y, top) * step(0.05, y);
  let inEcho = step(y, mid) * step(0.05, y);
  let line = 1.0 - smoothstep(0.0, 0.008, abs(y - top));
  var col = vec3f(0.055, 0.055, 0.055);
  col += vec3f(0.85, 0.85, 0.85) * inMain * 0.30;
  col += vec3f(0.0, 1.0, 0.64) * inEcho * 0.14;
  col += vec3f(0.0, 1.0, 0.64) * line * 0.80;
  col += vec3f(0.90, 0.90, 0.90) * dots * inMain * 0.45;
  col = mix(vec3f(0.055, 0.055, 0.055), col, edge);
  return vec4f(col, 1.0);
}`;

const GLSL = `void main() {
  float x = v_uv.x;
  float t = u_time;
  float v = 0.0;
  v += u_d0 * exp(-pow((x - 0.0000) * 5.0, 2.0));
  v += u_d1 * exp(-pow((x - 0.1667) * 5.0, 2.0));
  v += u_d2 * exp(-pow((x - 0.3333) * 5.0, 2.0));
  v += u_d3 * exp(-pow((x - 0.5000) * 5.0, 2.0));
  v += u_d4 * exp(-pow((x - 0.6667) * 5.0, 2.0));
  v += u_d5 * exp(-pow((x - 0.8333) * 5.0, 2.0));
  v += u_d6 * exp(-pow((x - 1.0000) * 5.0, 2.0));
  v = clamp(v * 0.85, 0.0, 1.0);
  float wave = sin(x * 16.0 + t * 0.8) * 0.018 * (0.35 + v);
  float wave2 = sin(x * 29.0 - t * 0.6) * 0.012 * (0.35 + v);
  float top = 0.16 + 0.60 * v + wave;
  float mid = 0.16 + 0.42 * v + wave2;
  float y = v_uv.y;
  vec2 cell = vec2(floor(v_uv.x * 240.0), floor(v_uv.y * 130.0));
  float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  float dots = step(0.93, h);
  float edge = smoothstep(0.0, 0.06, x) * (1.0 - smoothstep(0.94, 1.0, x));
  float inMain = step(y, top) * step(0.05, y);
  float inEcho = step(y, mid) * step(0.05, y);
  float line = 1.0 - smoothstep(0.0, 0.008, abs(y - top));
  vec3 col = vec3(0.055);
  col += vec3(0.85) * inMain * 0.30;
  col += vec3(0.0, 1.0, 0.64) * inEcho * 0.14;
  col += vec3(0.0, 1.0, 0.64) * line * 0.80;
  col += vec3(0.90) * dots * inMain * 0.45;
  col = mix(vec3(0.055), col, edge);
  fragColor = vec4(col, 1.0);
}`;

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function LayerChart({
  values,
  labels,
  title,
  caption,
}: {
  /** Seven normalised (0..1) day values, oldest → newest. */
  values: readonly number[];
  /** Seven day labels, oldest → newest. */
  labels: readonly string[];
  title: string;
  caption: string;
}) {
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const paused = userPaused ?? reduced;

  const params = useMemo<ShaderParam[]>(
    () =>
      PARAM_KEYS.map((key, i) => ({
        key,
        label: labels[i] ?? key,
        min: 0,
        max: 1,
        value: values[i] ?? 0,
      })),
    [labels, values],
  );
  const liveValues = useMemo<Record<string, number>>(
    () =>
      Object.fromEntries(PARAM_KEYS.map((key, i) => [key, values[i] ?? 0])),
    [values],
  );

  const err = status.state === "error" ? status.error : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="label-grid">{title}</span>
        <span className="flex items-center gap-2">
          <span className="label">
            {status.state === "ready"
              ? status.backend === "webgpu"
                ? "WebGPU"
                : "WebGL2"
              : status.state === "error"
                ? "Error"
                : "Compiling"}
          </span>
          <button
            type="button"
            onClick={() => setUserPaused((p) => !(p ?? reduced))}
            className="label border border-line px-2 py-1 text-foreground hover:bg-surface-2"
            aria-label={paused ? "Play chart" : "Pause chart"}
          >
            {paused ? "Play" : "Pause"}
          </button>
        </span>
      </div>
      <div className="relative overflow-hidden rounded-lg border border-line">
        <ShaderCanvas
          wgsl={WGSL}
          glsl={GLSL}
          params={params}
          values={liveValues}
          aspect="16:9"
          paused={paused}
          onStatus={setStatus}
          label={`${title} (shader chart)`}
        />
        {err && (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col gap-2 overflow-auto bg-surface/90 p-3"
          >
            <span className="label !text-foreground">Chart failed to run</span>
            <span className="text-sm text-muted">
              {err.errors.map((e) => e.message).join(" ")}
            </span>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted">{caption}</span>
        <span className="label shrink-0">
          {labels[0]} → {labels[labels.length - 1]}
        </span>
      </div>
    </div>
  );
}
