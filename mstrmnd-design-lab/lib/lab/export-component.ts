import { chromeFieldGlsl, CHROME_FIELD_PARAM_KEYS } from "@/chrome-field/chrome-field-source";
import { GLSL_VERTEX, glslPrelude } from "@/lib/shader/spec";
import { PARAM_KEYS, type LightFieldParams } from "./light-field-params";

/**
 * "Copy as component": a single self-contained client component for a Next.js
 * App Router app. No imports beyond React. The fragment is the same
 * `chromeFieldGlsl` source the design-lab /shader page uses, with the current
 * look baked in as constants.
 *
 * The template below is assembled with JSON.stringify so the shader can sit
 * inside a JS file without interpolation surprises.
 */
export function buildComponentSource(p: LightFieldParams, rendering: { fps: number; dpr: number } = { fps: 60, dpr: 1 }): string {
  const defaults = PARAM_KEYS.map((k) => `${k} = ${k === "blobs" ? Math.round(p[k]) : Math.round(p[k] * 100) / 100}`).join(", ");
  const frag = glslPrelude(CHROME_FIELD_PARAM_KEYS) + chromeFieldGlsl({ ...p, anchor: 0, mark: 0 });
  // Declarations, uniform keys and the knob object all come from the shared param list.
  const knobKeysLit = JSON.stringify(CHROME_FIELD_PARAM_KEYS);
  const knobsLit = `{ ${CHROME_FIELD_PARAM_KEYS.map((k) => ((PARAM_KEYS as readonly string[]).includes(k) ? k : `${k}: 0`)).join(", ")} }`;
  const propTypes = PARAM_KEYS.map((k) => `  ${k}?: number;`).join("\n");
  const depList = PARAM_KEYS.join(", ");
  const vertLit = JSON.stringify(GLSL_VERTEX);
  const fragLit = JSON.stringify(frag);

  return `"use client";

// Liquid-chrome field: the same WebGL2 shader as the MSTRMND design lab /shader
// page (chromeFieldGlsl). Paste into components/light-field.tsx and render
// <LightField /> inside any sized parent. Default look is monochrome mercury
// (dispersion = 0). Bump dispersion for a chromatic fringe at specular edges.
// - Selected DPR/FPS targets are baked in below; actual FPS depends on hardware
// - render loop stops while the tab is hidden
// - prefers-reduced-motion renders one still frame; no WebGL2 shows a static chrome field

import { useEffect, useRef, type CSSProperties } from "react";

const VERT = ${vertLit};

const FRAG = ${fragLit};

// Live knob values: the shared field reads them as float uniforms (anchor and mark stay 0).
const KNOB_KEYS = ${knobKeysLit} as const;

const STATIC_TIME = 1;
const MAX_DPR = ${Math.min(2, Math.max(0.5, rendering.dpr))};
const MAX_FPS = ${[30, 60, 120].includes(rendering.fps) ? rendering.fps : 60};

const FALLBACK =
  "radial-gradient(ellipse 38% 28% at 26% 24%, #d4d4d6aa, transparent 58%), " +
  "radial-gradient(ellipse 30% 24% at 72% 58%, #8a8a8e77, transparent 58%), " +
  "radial-gradient(ellipse 48% 36% at 48% 86%, #161618, transparent 70%), #050505";

export function LightField({
  ${defaults},
  className,
  style,
}: {
${propTypes}
  className?: string;
  style?: CSSProperties;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const knobsRef = useRef<Record<string, number>>(${knobsLit});
  const redrawRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    knobsRef.current = ${knobsLit};
    redrawRef.current?.();
  }, [${depList}]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let gl: WebGL2RenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let loc: Record<string, WebGLUniformLocation | null> = {};
    let raf = 0;
    let running = false;
    let disposed = false;
    let lastNow = 0;
    let acc = 0;
    const start = performance.now();
    const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };

    const compile = (type: number, src: string) => {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? "shader");
      return s;
    };

    const init = (): boolean => {
      gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
      if (!gl) return false;
      try {
        program = gl.createProgram()!;
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("link");
      } catch {
        return false;
      }
      gl.useProgram(program);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(program, "a_pos");
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      loc = {
        u_time: gl.getUniformLocation(program, "u_time"),
        u_resolution: gl.getUniformLocation(program, "u_resolution"),
        u_mouse: gl.getUniformLocation(program, "u_mouse"),
      };
      for (const k of KNOB_KEYS) loc["u_" + k] = gl.getUniformLocation(program, "u_" + k);
      return true;
    };

    const resize = () => {
      if (!gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR, 2048 / Math.max(1, wrap.clientWidth, wrap.clientHeight));
      const w = Math.max(1, Math.round(wrap.clientWidth * dpr));
      const h = Math.max(1, Math.round(wrap.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    const draw = (time: number) => {
      if (!gl || !program || gl.isContextLost()) return;
      gl.uniform1f(loc.u_time, time);
      gl.uniform2f(loc.u_resolution, canvas.width, canvas.height);
      gl.uniform2f(loc.u_mouse, mouse.x, mouse.y);
      const knobs = knobsRef.current;
      for (const k of KNOB_KEYS) gl.uniform1f(loc["u_" + k], knobs[k]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const frame = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.1) : 1 / 60;
      lastNow = now;
      acc += dt;
      const min = 1 / MAX_FPS;
      if (acc + 0.0005 < min) return;
      const elapsed = acc;
      acc -= min * Math.max(1, Math.floor((acc + 0.0005) / min));
      const kk = 1 - Math.exp(-elapsed * 6);
      mouse.x += (mouse.tx - mouse.x) * kk;
      mouse.y += (mouse.ty - mouse.y) * kk;
      draw((now - start) / 1000);
      canvas.dataset.frames = String((Number(canvas.dataset.frames) || 0) + 1);
    };

    const startLoop = () => {
      if (running || disposed || mq.matches || !gl || document.hidden) return;
      running = true;
      lastNow = performance.now(); acc = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const applyMode = () => {
      stop();
      if (!gl) {
        canvas.dataset.mode = "fallback";
        return;
      }
      if (mq.matches) {
        canvas.dataset.mode = "static";
        resize();
        draw(STATIC_TIME);
      } else {
        canvas.dataset.mode = "animated";
        resize();
        startLoop();
      }
    };

    const onVisibility = () => (document.hidden ? stop() : startLoop());
    const onMove = (e: PointerEvent) => {
      const r = wrap.getBoundingClientRect();
      if (!r.height) return;
      mouse.tx = (e.clientX - r.left) / r.width;
      mouse.ty = 1 - (e.clientY - r.top) / r.height;
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      stop();
    };
    const onRestored = () => {
      if (init()) applyMode();
      else canvas.dataset.mode = "fallback";
    };
    const ro = new ResizeObserver(() => {
      resize();
      if (mq.matches || !running) draw(mq.matches ? STATIC_TIME : (performance.now() - start) / 1000);
    });

    redrawRef.current = () => { if (!running) draw(mq.matches ? STATIC_TIME : (performance.now() - start) / 1000); };
    if (!init()) canvas.dataset.mode = "fallback";
    else applyMode();

    ro.observe(wrap);
    mq.addEventListener("change", applyMode);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    return () => {
      disposed = true;
      redrawRef.current = null;
      stop();
      ro.disconnect();
      mq.removeEventListener("change", applyMode);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      className={className}
      style={{ position: "relative", overflow: "hidden", background: FALLBACK, ...style }}
      aria-hidden
    >
      <canvas ref={canvasRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    </div>
  );
}
`;
}
