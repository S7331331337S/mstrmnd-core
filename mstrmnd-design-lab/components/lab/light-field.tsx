"use client";

import { useEffect, useRef } from "react";
import { buildSpectrumLut } from "@/lib/lab/oklch";
import type { LightFieldParams } from "@/lib/lab/light-field-params";
import { FRAG, VERT } from "./light-field.frag.glsl";

export type LightFieldMode = "animated" | "static" | "fallback";
export type LightFieldStats = { fps: number; scale: number };

/** Fixed film time for the reduced-motion frame, so the still is stable and reproducible. */
export const STATIC_TIME = 14;
const MAX_DPR = 1.5;
const LUT = new Float32Array(buildSpectrumLut());

type Props = {
  params: LightFieldParams;
  className?: string;
  onMode?: (mode: LightFieldMode) => void;
  onStats?: (stats: LightFieldStats) => void;
};

/**
 * Raw WebGL2 liquid-chrome field. Performance guards:
 * - DPR capped at 1.5, with an adaptive render scale if frames run long.
 * - The render loop is cancelled while the tab is hidden and resumes on return.
 * - `prefers-reduced-motion` renders one still frame (no loop, no cursor).
 * - Without WebGL2 the CSS chrome gradient underneath is all there is.
 * `data-mode` and `data-frames` are exposed on the canvas for testing.
 */
export function LightField({ params, className = "", onMode, onStats }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const paramsRef = useRef(params);
  const redrawRef = useRef<() => void>(() => {});
  const cbRef = useRef({ onMode, onStats });

  useEffect(() => {
    paramsRef.current = params;
    redrawRef.current();
  }, [params]);

  useEffect(() => {
    cbRef.current = { onMode, onStats };
  });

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
    let flowTime = 0;
    let frames = 0;
    let scale = 1;
    let sinceAdapt = 0;
    let warm = 15;
    let sumDt = 0;
    let statClock = 0;
    let statFrames = 0;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, k: 0, target: 0 };

    const setMode = (m: LightFieldMode) => {
      canvas.dataset.mode = m;
      cbRef.current.onMode?.(m);
    };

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
      gl.bindVertexArray(gl.createVertexArray());
      loc = {};
      for (const n of ["uRes", "uTime", "uMouse", "uPointer", "uThickness", "uGrain", "uRefraction", "uIntensity", "uFringe"]) {
        loc[n] = gl.getUniformLocation(program, n);
      }
      gl.uniform3fv(gl.getUniformLocation(program, "uLut"), LUT);
      return true;
    };

    const resize = () => {
      if (!gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const s = mq.matches ? 1 : scale;
      const w = Math.max(2, Math.round(wrap.clientWidth * dpr * s));
      const h = Math.max(2, Math.round(wrap.clientHeight * dpr * s));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    const draw = (time: number, pointer: number) => {
      if (!gl || !program || gl.isContextLost()) return;
      const p = paramsRef.current;
      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform1f(loc.uTime, time);
      gl.uniform2f(loc.uMouse, mouse.x, mouse.y);
      gl.uniform1f(loc.uPointer, pointer);
      gl.uniform1f(loc.uThickness, p.thickness);
      gl.uniform1f(loc.uGrain, p.grain);
      gl.uniform1f(loc.uRefraction, p.refraction);
      gl.uniform1f(loc.uIntensity, p.intensity);
      gl.uniform1f(loc.uFringe, p.fringe);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const drawStatic = () => {
      resize();
      draw(STATIC_TIME, 0);
    };

    const frame = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.1) : 1 / 60;
      lastNow = now;
      flowTime += dt * paramsRef.current.flow;
      const kk = 1 - Math.exp(-dt * 6);
      mouse.x += (mouse.tx - mouse.x) * kk;
      mouse.y += (mouse.ty - mouse.y) * kk;
      mouse.k += (mouse.target - mouse.k) * kk;
      draw(flowTime + 3, mouse.k);
      frames++;
      canvas.dataset.frames = String(frames);

      // Adaptive render scale: if the GPU can't hold ~60fps, trade resolution for it.
      if (warm > 0) {
        warm--;
      } else {
        sumDt += dt;
        if (++sinceAdapt >= 40) {
          const avg = sumDt / sinceAdapt;
          if (avg > 0.0195 && scale > 0.5) {
            scale = Math.max(0.5, scale * 0.8);
            resize();
          } else if (avg < 0.0094 && scale < 1) {
            // Headroom: step back up only if the predicted cost at the larger size still fits.
            scale = Math.min(1, scale * 1.25);
            resize();
          }
          sinceAdapt = 0;
          sumDt = 0;
        }
      }
      statFrames++;
      if (now - statClock >= 500) {
        if (statClock) cbRef.current.onStats?.({ fps: Math.round((statFrames * 1000) / (now - statClock)), scale });
        statClock = now;
        statFrames = 0;
      }
    };

    const start = () => {
      if (running || disposed || mq.matches || !gl || document.hidden) return;
      running = true;
      lastNow = 0;
      sinceAdapt = 0;
      sumDt = 0;
      warm = 15;
      statClock = 0;
      statFrames = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const applyMode = () => {
      stop();
      if (!gl) return setMode("fallback");
      if (mq.matches) {
        setMode("static");
        drawStatic();
      } else {
        setMode("animated");
        resize();
        start();
      }
    };

    const onVisibility = () => (document.hidden ? stop() : start());
    const onMove = (e: PointerEvent) => {
      const r = wrap.getBoundingClientRect();
      if (!r.height) return;
      mouse.tx = (e.clientX - r.left - r.width / 2) / r.height;
      mouse.ty = -(e.clientY - r.top - r.height / 2) / r.height;
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      mouse.target = inside ? 1 : 0;
    };
    const onLeave = () => (mouse.target = 0);
    const onLost = (e: Event) => {
      e.preventDefault();
      stop();
    };
    const onRestored = () => {
      if (init()) applyMode();
      else setMode("fallback");
    };
    const ro = new ResizeObserver(() => {
      resize();
      if (mq.matches || !running) draw(mq.matches ? STATIC_TIME : flowTime + 3, mq.matches ? 0 : mouse.k);
    });

    redrawRef.current = () => {
      if (gl && !running && !document.hidden) draw(mq.matches ? STATIC_TIME : flowTime + 3, mq.matches ? 0 : mouse.k);
    };

    if (!init()) setMode("fallback");
    else applyMode();

    ro.observe(wrap);
    mq.addEventListener("change", applyMode);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointercancel", onLeave);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    return () => {
      disposed = true;
      stop();
      ro.disconnect();
      mq.removeEventListener("change", applyMode);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointercancel", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      redrawRef.current = () => {};
    };
  }, []);

  // Don't add `relative` when the caller positions it (Tailwind source order would let it win).
  const positioned = /\b(?:absolute|fixed|sticky)\b/.test(className);
  return (
    <div ref={wrapRef} className={`${positioned ? "" : "relative "}overflow-hidden bg-background ${className}`} aria-hidden>
      {/* First paint and the no-WebGL2 fallback: a static monochrome chrome field. */}
      <div className="lf-fallback absolute inset-0" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" data-mode="loading" data-frames="0" />
    </div>
  );
}
