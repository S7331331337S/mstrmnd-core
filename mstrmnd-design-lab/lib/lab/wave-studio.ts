/**
 * Liquid-Mercury Wave Tank — clean-room 2D wave-equation heightfield solver and mercury shading.
 * Pure TypeScript, zero dependencies, deterministic. No ambient motion: the field starts at rest and
 * returns to exact rest (all zeros) after a pulse decays, under a hard 6 s cap.
 */

export const GRID_W = 160;
export const GRID_H = 100;
/** Fixed simulation step (s). */
export const SIM_DT = 1 / 120;
/** Hard cap: a pulse is fully settled by this time (s). */
export const HARD_CAP_S = 6;
/** Tail fade window before the hard cap (s). */
export const TAIL_FADE_S = 1.2;
/** Below this max |height| after MIN_ACTIVE_S the surface is snapped to rest. */
export const REST_EPS = 0.006;
export const MIN_ACTIVE_S = 0.8;
/** Fraction of the uniform offset removed per step. */
export const MEAN_BLEED = 0.02;

export interface WaveParams {
  /** 0..1 */
  energy: number;
  /** 0..1 */
  damping: number;
  /** 0..1 */
  specular: number;
  /** 0..1, default 0 */
  fringe: number;
}

export const DEFAULT_PARAMS: WaveParams = { energy: 0.6, damping: 0.45, specular: 0.6, fringe: 0 };

export class WaveField {
  readonly w: number;
  readonly h: number;
  cur: Float32Array;
  prev: Float32Array;
  private next: Float32Array;
  /** Seconds since the most recent pulse; Infinity when at rest. */
  t = Infinity;
  steps = 0;

  constructor(w = GRID_W, h = GRID_H) {
    this.w = w;
    this.h = h;
    this.cur = new Float32Array(w * h);
    this.prev = new Float32Array(w * h);
    this.next = new Float32Array(w * h);
  }

  get atRest(): boolean {
    return this.t === Infinity;
  }

  clear() {
    this.cur.fill(0);
    this.prev.fill(0);
    this.next.fill(0);
    this.t = Infinity;
  }

  /** Inject a smooth radial velocity impulse (a raised cosine bump) centred at normalized (nx, ny). */
  pulse(nx: number, ny: number, energy: number) {
    const cx = Math.min(1, Math.max(0, nx)) * (this.w - 1);
    const cy = Math.min(1, Math.max(0, ny)) * (this.h - 1);
    const radius = 7;
    const amp = 0.35 + 0.65 * Math.min(1, Math.max(0, energy));
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < radius) {
          const k = 0.5 * (1 + Math.cos((Math.PI * d) / radius));
          // Velocity impulse (prev is lowered), so the surface carries no lasting offset.
          this.prev[y * this.w + x] -= amp * k;
        }
      }
    }
    this.t = 0;
  }

  /** Damping coefficient per step from the 0..1 knob and elapsed time (tail fade near the cap). */
  dampingRate(damping: number): number {
    const base = 0.012 + 0.05 * Math.min(1, Math.max(0, damping));
    let tail = 0;
    const fadeStart = HARD_CAP_S - TAIL_FADE_S;
    if (this.t > fadeStart) {
      const k = Math.min(1, (this.t - fadeStart) / TAIL_FADE_S);
      tail = 0.25 * k * k;
    }
    return Math.min(0.5, base + tail);
  }

  /** One explicit leapfrog step of u_tt = c^2 lap(u) - gamma u_t, Neumann (reflecting) walls. */
  step(damping: number) {
    const { w, h, cur, prev } = this;
    const c2 = 0.245; // c^2 dt^2 / dx^2, < 0.5 for 2D stability
    const g = this.dampingRate(damping);
    const a = 1 / (1 + g);
    const out = this.next;
    for (let y = 0; y < h; y++) {
      const ym = y > 0 ? y - 1 : 0;
      const yp = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const i = y * w + x;
        const lap = cur[y * w + xm] + cur[y * w + xp] + cur[ym * w + x] + cur[yp * w + x] - 4 * cur[i];
        out[i] = a * (2 * cur[i] - (1 - g) * prev[i] + c2 * lap);
      }
    }
    this.next = prev;
    this.prev = cur;
    this.cur = out;
    // Reflecting walls conserve the impulse's net offset; bleed the uniform (zero-gradient) mode
    // so the surface relaxes back to its flat level instead of settling lifted.
    let mean = 0;
    for (let i = 0; i < out.length; i++) mean += out[i];
    mean /= out.length;
    const keep = 1 - MEAN_BLEED;
    for (let i = 0; i < out.length; i++) {
      out[i] -= mean * (1 - keep);
      this.prev[i] -= mean * (1 - keep);
    }
    const fadeStart = HARD_CAP_S - TAIL_FADE_S;
    if (this.t > fadeStart) {
      // Smooth amplitude fade so the tail reaches exact rest just before the hard cap.
      const k0 = Math.min(1, Math.max(0, (this.t - fadeStart) / TAIL_FADE_S));
      const k1 = Math.min(1, Math.max(0, (this.t + SIM_DT - fadeStart) / TAIL_FADE_S));
      const e0 = 1 - k0 * k0 * (3 - 2 * k0);
      const e1 = 1 - k1 * k1 * (3 - 2 * k1);
      const ratio = e0 > 1e-9 ? e1 / e0 : 0;
      for (let i = 0; i < out.length; i++) {
        out[i] *= ratio;
        this.prev[i] *= ratio;
      }
    }
    this.steps++;
    this.t += SIM_DT;
    if (this.t >= HARD_CAP_S - SIM_DT / 2) {
      this.clear();
      return;
    }
    if (this.t >= MIN_ACTIVE_S && this.maxAbs() < REST_EPS && this.maxDelta() < REST_EPS) this.clear();
  }

  maxAbs(): number {
    let m = 0;
    for (let i = 0; i < this.cur.length; i++) {
      const v = Math.abs(this.cur[i]);
      if (v > m) m = v;
    }
    return m;
  }

  maxDelta(): number {
    let m = 0;
    for (let i = 0; i < this.cur.length; i++) {
      const v = Math.abs(this.cur[i] - this.prev[i]);
      if (v > m) m = v;
    }
    return m;
  }

  isFinite(): boolean {
    for (let i = 0; i < this.cur.length; i++) if (!Number.isFinite(this.cur[i])) return false;
    return true;
  }

  /** Discrete wave energy: kinetic (velocity^2) + potential (gradient^2). */
  energy(): number {
    const { w, h, cur, prev } = this;
    let e = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = (cur[i] - prev[i]) / SIM_DT;
        const gx = x < w - 1 ? cur[i + 1] - cur[i] : 0;
        const gy = y < h - 1 ? cur[i + w] - cur[i] : 0;
        e += v * v * SIM_DT * SIM_DT + 0.245 * (gx * gx + gy * gy);
      }
    }
    return e;
  }

  at(x: number, y: number): number {
    const cx = Math.min(this.w - 1, Math.max(0, x));
    const cy = Math.min(this.h - 1, Math.max(0, y));
    return this.cur[cy * this.w + cx];
  }

  /** Bicubic (Catmull-Rom) reconstruction: C1-continuous, so slopes (finite differences) have no grid-cell creases. */
  sampleCubic(u: number, v: number): number {
    const x = Math.min(1, Math.max(0, u)) * (this.w - 1);
    const y = Math.min(1, Math.max(0, v)) * (this.h - 1);
    const x1 = Math.floor(x);
    const y1 = Math.floor(y);
    const fx = x - x1;
    const fy = y - y1;
    const cr = (a: number, b: number, c: number, d: number, t: number) =>
      0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    const rows: number[] = [];
    for (let j = -1; j <= 2; j++) {
      rows.push(cr(this.at(x1 - 1, y1 + j), this.at(x1, y1 + j), this.at(x1 + 1, y1 + j), this.at(x1 + 2, y1 + j), fx));
    }
    return cr(rows[0], rows[1], rows[2], rows[3], fy);
  }

  sample(u: number, v: number): number {
    // bilinear, u,v in 0..1
    const x = Math.min(1, Math.max(0, u)) * (this.w - 1);
    const y = Math.min(1, Math.max(0, v)) * (this.h - 1);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const a = this.at(x0, y0);
    const b = this.at(x0 + 1, y0);
    const c = this.at(x0, y0 + 1);
    const d = this.at(x0 + 1, y0 + 1);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
}

/* ------------------------------------------------------------ shading */

export const ASPECT = GRID_W / GRID_H;

function softbox(ry: number, c: number, w: number): number {
  const d = (ry - c) / w;
  return Math.exp(-d * d);
}

/**
 * Fixed studio environment looked up by the reflection vector: a dark room with a broad overhead
 * softbox, a narrower bright strip inside it, and a low rim. Returns 0..1 luminance.
 */
export function studio(ry: number, rz: number, specular: number): number {
  const up = Math.max(0, rz) ** 0.5;
  const broad = softbox(ry, 0.3, 0.42) * up;
  const strip = softbox(ry, 0.46, 0.09) * up;
  const rim = softbox(ry, -0.62, 0.12) * 0.3;
  const dome = 0.05 + 0.08 * Math.max(0, ry + 0.4);
  const lit = dome + 0.42 * broad + 0.5 * strip + rim;
  const spec = strip ** 3 * (0.15 + 0.6 * Math.min(1, Math.max(0, specular)));
  return Math.min(1, lit + spec);
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/** Subtle perspective view ray from the surface point (u, v in 0..1) toward the viewer. */
export function viewRay(u: number, v: number): [number, number, number] {
  const vx = (u - 0.5) * 0.45;
  const vy = (0.5 - v) * 0.45;
  const l = Math.hypot(vx, vy, 1);
  return [vx / l, vy / l, 1 / l];
}

/** Curved studio sheen across the still surface: a soft diagonal band, slightly brighter toward the top. */
export function stillSheen(u: number, v: number): number {
  const t = (u * 0.55 + (1 - v) * 0.45 - 0.42) / 0.3;
  const band = Math.exp(-(t * t));
  const dx = u - 0.38;
  const dy = v - 0.3;
  const glow = Math.exp(-(dx * dx + dy * dy) / 0.18);
  return 0.056 + 0.028 * band + 0.016 * glow + 0.010 * (1 - v);
}

function slopeAt(field: WaveField, u: number, v: number): [number, number, number] {
  const e = 1 / GRID_W;
  const h = field.sampleCubic(u, v);
  const hx = (field.sampleCubic(u + e, v) - field.sampleCubic(u - e, v)) / (2 * e);
  const hy = (field.sampleCubic(u, v + e / ASPECT) - field.sampleCubic(u, v - e / ASPECT)) / (2 * e);
  return [h, hx, hy];
}

const NORMAL_GAIN = 0.7;
function normalOf(hx: number, hy: number): [number, number, number] {
  const nx = -hx * NORMAL_GAIN;
  const ny = -hy * NORMAL_GAIN;
  const l = Math.hypot(nx, ny, 1);
  return [nx / l, ny / l, 1 / l];
}

/** Highlight ceiling: no output channel goes above this (prevents blowout). */
export const HIGHLIGHT_CAP = 0.93;

function lumOf(field: WaveField, u: number, v: number, specular: number): number {
  const [h, hx, hy] = slopeAt(field, u, v);
  const [nx, ny, nz] = normalOf(hx, hy);
  const [vx, vy, vz] = viewRay(u, v);
  // reflect the view ray about the normal: R = 2 (N.V) N - V
  const d = nx * vx + ny * vy + nz * vz;
  const rx = 2 * d * nx - vx;
  const ry = 2 * d * ny - vy;
  const rz = 2 * d * nz - vz;
  // Environment relative to what the flat surface reflects at this pixel, so still mercury stays
  // at the dark sheen while tilted ripples swing brighter (crests) and darker (troughs).
  const env = studio(ry, rz, specular) - studio(-vy, vz, specular);
  const body = env * (1 + 0.35 * Math.max(-1, Math.min(1, h * 1.5)));
  return Math.min(HIGHLIGHT_CAP, Math.max(0.012, stillSheen(u, v) + 0.8 * body));
}

/**
 * Shade one point of the surface. Coordinates u,v in 0..1. Fringe 0 gives r == g == b exactly.
 * Fringe > 0 shifts the surface lookup per channel along the local slope, a faint edge dispersion
 * that only appears where the surface tilts; output is capped so highlights never blow out.
 */
export function shadeAt(field: WaveField, u: number, v: number, p: WaveParams): RGB {
  const L = lumOf(field, u, v, p.specular);
  const fringe = Math.min(1, Math.max(0, p.fringe));
  if (fringe === 0) return { r: L, g: L, b: L };
  const [, hx, hy] = slopeAt(field, u, v);
  const mag = Math.hypot(hx, hy);
  if (mag < 1e-6) return { r: L, g: L, b: L };
  const tilt = Math.min(1, mag * 0.35);
  const off = 0.006 * fringe * (0.4 + 0.6 * tilt);
  const dx = (hx / mag) * off;
  const dy = (hy / mag) * off * ASPECT;
  const Lr = lumOf(field, u + dx, v + dy, p.specular);
  const Lb = lumOf(field, u - dx, v - dy, p.specular);
  const amt = fringe * (0.35 + 0.65 * tilt);
  const cap = (x: number) => Math.min(HIGHLIGHT_CAP, Math.max(0, x));
  return { r: cap(L + (Lr - L) * amt), g: cap(L), b: cap(L + (Lb - L) * amt) };
}

/** Render the field to RGBA bytes (used by Canvas2D path and tests). */
export function renderRGBA(field: WaveField, w: number, h: number, p: WaveParams): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = shadeAt(field, (x + 0.5) / w, (y + 0.5) / h, p);
      const i = (y * w + x) * 4;
      out[i] = Math.round(255 * c.r);
      out[i + 1] = Math.round(255 * c.g);
      out[i + 2] = Math.round(255 * c.b);
      out[i + 3] = 255;
    }
  }
  return out;
}

/** OKLab chroma of an sRGB 0..255 triplet. */
export function oklabChroma(r8: number, g8: number, b8: number): number {
  const lin = (x: number) => {
    x /= 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const r = lin(r8);
  const g = lin(g8);
  const b = lin(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return Math.hypot(A, B);
}

export function maxChroma(rgba: Uint8ClampedArray): number {
  let m = 0;
  for (let i = 0; i < rgba.length; i += 4) m = Math.max(m, oklabChroma(rgba[i], rgba[i + 1], rgba[i + 2]));
  return m;
}

/* --------------------------------------------------- static contour poster */

/** Deterministic frozen ripple field used for the static mercury contour poster. */
export function posterField(): WaveField {
  const f = new WaveField();
  const sources: [number, number, number][] = [
    [0.38, 0.5, 1],
    [0.74, 0.34, 0.55],
  ];
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      let v = 0;
      for (const [sx, sy, a] of sources) {
        const d = Math.hypot((x / (f.w - 1) - sx) * ASPECT, y / (f.h - 1) - sy);
        v += a * Math.cos(d * 46) * Math.exp(-d * 3.2);
      }
      f.cur[y * f.w + x] = v * 0.5;
    }
  }
  return f;
}

/** SVG path data of contour lines of the poster field (marching squares), in a GRID_W x GRID_H viewBox. */
export function contourPaths(levels: readonly number[] = [-0.3, -0.2, -0.12, -0.06, 0.06, 0.12, 0.2, 0.3]): { level: number; d: string }[] {
  const f = posterField();
  return levels.map((lv) => {
    const segs: string[] = [];
    const ip = (x1: number, y1: number, v1: number, x2: number, y2: number, v2: number) => {
      const t = (lv - v1) / (v2 - v1 || 1e-9);
      return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t] as const;
    };
    for (let y = 0; y < f.h - 1; y++) {
      for (let x = 0; x < f.w - 1; x++) {
        const v0 = f.at(x, y);
        const v1 = f.at(x + 1, y);
        const v2 = f.at(x + 1, y + 1);
        const v3 = f.at(x, y + 1);
        const pts: (readonly [number, number])[] = [];
        if (v0 > lv !== v1 > lv) pts.push(ip(x, y, v0, x + 1, y, v1));
        if (v1 > lv !== v2 > lv) pts.push(ip(x + 1, y, v1, x + 1, y + 1, v2));
        if (v2 > lv !== v3 > lv) pts.push(ip(x + 1, y + 1, v2, x, y + 1, v3));
        if (v3 > lv !== v0 > lv) pts.push(ip(x, y + 1, v3, x, y, v0));
        for (let i = 0; i + 1 < pts.length; i += 2) {
          segs.push("M" + pts[i][0].toFixed(2) + " " + pts[i][1].toFixed(2) + "L" + pts[i + 1][0].toFixed(2) + " " + pts[i + 1][1].toFixed(2));
        }
      }
    }
    return { level: lv, d: segs.join("") };
  });
}

/**
 * Pack heights (-4..4) into two 8-bit channels (hi, lo) of an RGBA8 texture. The texture is sampled
 * with NEAREST and decoded per texel in the shader: hardware LINEAR filtering on packed bytes would
 * corrupt interpolated heights wherever the low byte wraps 255 -> 0 between neighbouring texels.
 */
export const HEIGHT_RANGE = 4;

export function encodeHeight(h: number): [number, number] {
  const v = Math.round(Math.min(1, Math.max(0, (h + HEIGHT_RANGE) / (2 * HEIGHT_RANGE))) * 65535);
  return [v >> 8, v & 255];
}

export function decodeHeight(hi: number, lo: number): number {
  return ((hi * 256 + lo) / 65535) * 2 * HEIGHT_RANGE - HEIGHT_RANGE;
}

export function encodeField(field: WaveField): Uint8Array {
  const n = field.w * field.h;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [hi, lo] = encodeHeight(field.cur[i]);
    out[i * 4] = hi;
    out[i * 4 + 1] = lo;
    out[i * 4 + 2] = 0;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Reference decode used by the shader: unpack 4 neighbours, then bilinearly interpolate. */
export function sampleDecodedBilinear(bytes: Uint8Array, w: number, h: number, u: number, v: number): number {
  const x = Math.min(1, Math.max(0, u)) * w - 0.5;
  const y = Math.min(1, Math.max(0, v)) * h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (ix: number, iy: number) => {
    const cx = Math.min(w - 1, Math.max(0, ix));
    const cy = Math.min(h - 1, Math.max(0, iy));
    const k = (cy * w + cx) * 4;
    return decodeHeight(bytes[k], bytes[k + 1]);
  };
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** The buggy alternative: bilinearly filter the packed bytes first, then decode (byte-carry spikes). */
export function sampleBytesThenDecode(bytes: Uint8Array, w: number, h: number, u: number, v: number): number {
  const x = Math.min(1, Math.max(0, u)) * w - 0.5;
  const y = Math.min(1, Math.max(0, v)) * h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const ch = (ix: number, iy: number, c: number) => {
    const cx = Math.min(w - 1, Math.max(0, ix));
    const cy = Math.min(h - 1, Math.max(0, iy));
    return bytes[(cy * w + cx) * 4 + c];
  };
  const bl = (c: number) => {
    const a = ch(x0, y0, c);
    const b = ch(x0 + 1, y0, c);
    const cc = ch(x0, y0 + 1, c);
    const d = ch(x0 + 1, y0 + 1, c);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
  };
  return decodeHeight(bl(0), bl(1));
}

