/**
 * OKLCH -> linear sRGB, plus the closed spectrum lookup table the light-field
 * shader samples. OKLCH is the source of truth (see design-layer/tokens.ts);
 * this is the one place it is converted for the GPU.
 */

export type Rgb = [number, number, number];

/** Björn Ottosson's OKLab -> linear sRGB. Unclamped. */
function oklabToLinear(L: number, a: number, b: number): Rgb {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (c: Rgb) => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH to linear sRGB. Out-of-gamut colours lose chroma (never lightness or hue). */
export function oklchToLinearSrgb(L: number, C: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  let lo = 0;
  let hi = C;
  let rgb = oklabToLinear(L, C * Math.cos(h), C * Math.sin(h));
  if (!inGamut(rgb)) {
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const t = oklabToLinear(L, mid * Math.cos(h), mid * Math.sin(h));
      if (inGamut(t)) lo = mid;
      else hi = mid;
    }
    rgb = oklabToLinear(L, lo * Math.cos(h), lo * Math.sin(h));
  }
  return rgb.map((v) => Math.min(1, Math.max(0, v))) as Rgb;
}

export function linearToSrgbByte(v: number): number {
  const c = Math.min(1, Math.max(0, v));
  const e = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(e * 255);
}

/** Equal-lightness spectrum from the design layer (L = 0.74), in hue order. */
export const SPECTRUM_STOPS = [
  { L: 0.74, C: 0.147, h: 18 },
  { L: 0.74, C: 0.144, h: 75 },
  { L: 0.74, C: 0.159, h: 158 },
  { L: 0.74, C: 0.124, h: 220 },
  { L: 0.74, C: 0.129, h: 285 },
] as const;

export const LUT_SIZE = 16;

/**
 * Closed loop through the spectrum, interpolated in OKLCH along the
 * increasing-hue path (red -> amber -> mint -> cyan -> violet -> back to red),
 * sampled at LUT_SIZE points. Returns a flat linear-sRGB array (LUT_SIZE * 3).
 */
export function buildSpectrumLut(size = LUT_SIZE): number[] {
  const n = SPECTRUM_STOPS.length;
  const out: number[] = [];
  for (let k = 0; k < size; k++) {
    const u = (k / size) * n;
    const i = Math.floor(u) % n;
    const f = u - Math.floor(u);
    const a = SPECTRUM_STOPS[i];
    const b = SPECTRUM_STOPS[(i + 1) % n];
    const hb = b.h < a.h ? b.h + 360 : b.h;
    const rgb = oklchToLinearSrgb(a.L + (b.L - a.L) * f, a.C + (b.C - a.C) * f, a.h + (hb - a.h) * f);
    out.push(+rgb[0].toFixed(4), +rgb[1].toFixed(4), +rgb[2].toFixed(4));
  }
  return out;
}
