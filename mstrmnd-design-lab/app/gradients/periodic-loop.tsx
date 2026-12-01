"use client";

import { useEffect, useRef } from "react";

/**
 * Time is an angle: θ = 2π (t mod T) / T. The field is a function of
 * sin θ and cos θ only, so the frame at t = T equals the frame at t = 0.
 * (The same principle as a CSS `--angle` 0deg→360deg loop, and as mapping
 * time onto a circle so a recording joins cleanly.)
 *
 * The five equal-L spectrum stops are sampled as a *closed* ramp (last =
 * first). This is not a copy of any retro-loops scene or dither.
 */
export const LOOP_PERIOD = 6;

export function periodicField(u: number, v: number, theta: number): number {
  const cs = Math.cos(theta);
  const sn = Math.sin(theta);
  return 0.5 + 0.5 * Math.sin(u * 8 + cs * 1.4) * Math.cos(v * 8 + sn * 1.4);
}

/** Closed equal-L spectrum, matching the design-layer tokens. */
const STOPS: Array<[number, number, number]> = [
  [0.74, 0.147, 18],
  [0.74, 0.144, 75],
  [0.74, 0.159, 158],
  [0.74, 0.124, 220],
  [0.74, 0.129, 285],
  [0.74, 0.147, 18],
];

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function sampleRamp(lut: Array<[number, number, number]>, t: number): [number, number, number] {
  const x = ((t % 1) + 1) % 1;
  const i = x * (lut.length - 1);
  const lo = Math.floor(i);
  const hi = Math.min(lut.length - 1, lo + 1);
  const f = i - lo;
  const a = lut[lo], b = lut[hi];
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
}

export function PeriodicLoop({ period = LOOP_PERIOD }: { period?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 480;
    const H = 240;
    canvas.width = W;
    canvas.height = H;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    const pctx = probe.getContext("2d", { willReadFrequently: true })!;
    const lut: Array<[number, number, number]> = STOPS.map(([L, C, H]) => {
      pctx.fillStyle = `oklch(${L} ${C} ${H})`;
      pctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = pctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    });

    const img = ctx.createImageData(W, H);
    const data = img.data;
    let raf = 0;
    const t0 = performance.now();

    const paint = (theta: number) => {
      for (let y = 0; y < H; y++) {
        const v = y / H - 0.5;
        for (let x = 0; x < W; x++) {
          const u = (x / W - 0.5) * (W / H);
          const [r, g, b] = sampleRamp(lut, periodicField(u, v, theta));
          const k = (y * W + x) * 4;
          data[k] = r;
          data[k + 1] = g;
          data[k + 2] = b;
          data[k + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    };

    if (reduce) {
      paint(0);
      return;
    }

    const frame = (now: number) => {
      const t = ((now - t0) / 1000) % period;
      paint((t / period) * Math.PI * 2);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [period]);

  return (
    <figure className="border border-line-strong">
      <canvas
        ref={ref}
        className="block h-48 w-full"
        style={{ imageRendering: "auto" }}
        aria-label={`A spectrum field that loops every ${period} seconds. Time is an angle, so the last frame matches the first.`}
      />
      <figcaption className="border-t border-line bg-surface p-5 text-[13px] leading-relaxed text-muted">
        Periodic time, T = {period}s. θ = 2π (t mod T) / T, and the field is a function of sin θ and
        cos θ, so the frame at t = T equals the frame at t = 0. The spectrum ramp is closed (last
        stop = first). Frozen when <span className="mono text-muted-strong">prefers-reduced-motion</span> is on.
      </figcaption>
    </figure>
  );
}
