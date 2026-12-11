/**
 * Liquid-chrome field, written against the shared show_shader contract in
 * lib/shader/spec.ts (the host supplies vs_main and the uniforms).
 *
 * Reference: the Vercel X promo — pure monochrome mercury on pure black,
 * viscous metaball tendrils and droplets, sharp white speculars, dark
 * environment reflections, and mostly empty black frame.
 *
 * It is a small sphere-traced scene: smooth-union metaballs (each with two
 * trailing droplets so they stretch into tendrils), a fake studio HDRI
 * (soft boxes and strip lights on a near-black room), Fresnel mirror shading
 * and sharp point speculars. `dispersion` splits the environment lookup per
 * channel so a faint chromatic fringe appears only where the mirror image has
 * hard edges; at 0 the frame is strictly monochrome.
 *
 * UV is (0,0) bottom-left, y up. Pointer is u.mouse in 0..1, y up. Knob
 * values are live uniforms (`u.blobs` / `u_blobs`, and the same for
 * viscosity, speed, specular, dispersion, soften, anchor, mark) so the host can
 * update them on the running program without recompiling or remounting.
 * Metaball count is a uniform too; the loop is bounded at 12 (the max)
 * and breaks once i reaches the live count.
 */

export type ChromeFieldOptions = {
  /** Metaball count, 2..12. */
  blobs?: number;
  /** 0 watery .. 1 thick mercury. Raises the smooth-union radius and slows motion. */
  viscosity?: number;
  /** Time scale. */
  speed?: number;
  /** Sharp specular gain, 0..2. */
  specular?: number;
  /** Chromatic fringe at specular edges, 0..1. Default 0 = pure monochrome. */
  dispersion?: number;
  /**
   * Opt-in highlight softening, 0..1. Widens the hairline strip-light reflections
   * in the studio environment so they read as soft bands instead of thin white
   * seams. Default 0 leaves the shader math unchanged (hairline lines intact).
   */
  soften?: number;
  /** Shift the liquid along x, -1..1 (keeps one side of the frame black). */
  anchor?: number;
  /** 0..1: coalesce into the MSTRMND "M" and settle (starts a few seconds after mount). */
  mark?: number;
};

export const CHROME_FIELD_DEFAULTS = {
  blobs: 12,
  viscosity: 0.65,
  speed: 1,
  specular: 1,
  dispersion: 0,
  soften: 0,
  anchor: 0,
  mark: 0,
} as const satisfies Required<ChromeFieldOptions>;

/** Live uniforms for ShaderCanvas. Keep this list stable; only `values` should change at runtime. */
export const CHROME_FIELD_PARAMS = [
  { key: "blobs", min: 2, max: 12, value: CHROME_FIELD_DEFAULTS.blobs },
  { key: "viscosity", min: 0, max: 1, value: CHROME_FIELD_DEFAULTS.viscosity },
  { key: "speed", min: 0.05, max: 4, value: CHROME_FIELD_DEFAULTS.speed },
  { key: "specular", min: 0, max: 2, value: CHROME_FIELD_DEFAULTS.specular },
  { key: "dispersion", min: 0, max: 1, value: CHROME_FIELD_DEFAULTS.dispersion },
  { key: "soften", min: 0, max: 1, value: CHROME_FIELD_DEFAULTS.soften },
  { key: "anchor", min: -1, max: 1, value: CHROME_FIELD_DEFAULTS.anchor },
  { key: "mark", min: 0, max: 1, value: CHROME_FIELD_DEFAULTS.mark },
] as const;

export type ChromeFieldResolved = Required<ChromeFieldOptions>;

/** Every uniform key the shader reads. Hosts and exports derive declarations from this, never by hand. */
export const CHROME_FIELD_PARAM_KEYS: readonly string[] = CHROME_FIELD_PARAMS.map((p) => p.key);

/** CHROME_FIELD_PARAMS with first-paint values baked in. Pass to ShaderCanvas `params` once and keep it stable. */
export function chromeFieldShaderParams(initial: ChromeFieldResolved) {
  return CHROME_FIELD_PARAMS.map((p) => ({ ...p, value: initial[p.key] }));
}

export function resolveChromeField(o: ChromeFieldOptions = {}): ChromeFieldResolved {
  const d = CHROME_FIELD_DEFAULTS;
  const c = (v: number | undefined, lo: number, hi: number, dv: number) => Math.min(hi, Math.max(lo, Number.isFinite(v as number) ? (v as number) : dv));
  return {
    blobs: Math.round(c(o.blobs, 2, 12, d.blobs)),
    viscosity: c(o.viscosity, 0, 1, d.viscosity),
    speed: c(o.speed, 0.05, 4, d.speed),
    specular: c(o.specular, 0, 2, d.specular),
    dispersion: c(o.dispersion, 0, 1, d.dispersion),
    soften: c(o.soften, 0, 1, d.soften),
    anchor: c(o.anchor, -1, 1, d.anchor),
    mark: c(o.mark, 0, 1, d.mark),
  };
}

export function chromeFieldWgsl(_options?: ChromeFieldOptions): string {
  // Options are ignored: knobs travel as ShaderCanvas `values` (u.blobs, u.viscosity, …).
  return `const CANVAS: f32 = 0.019607843;

// R1 low-discrepancy sequence for per-bead variation (identical on every GPU), plus a sin hash for the dither.
fn hash1(n: f32) -> f32 { return fract(n * 0.7548776662 + 0.5698402909); }
fn hashN(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }

fn bp(f: f32, t: f32) -> vec3f {
  // Beads on two crossing strands: neighbours sit close, so they fuse into tendrils.
  let a = t * 0.27 + f * 0.3 + step(0.5, fract(f * 0.5)) * 2.4;
  return vec3f(
    sin(a + 0.6 * sin(a * 0.37)) * 2.0 + u.anchor * 1.5,
    cos(a * 0.8 + 1.3 + 0.5 * sin(a * 0.5)) * 1.05 + 0.3 * sin(f * 3.1 + t * 0.2),
    sin(a * 1.3 + f) * 0.5);
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

fn capsule(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

// Corner points of the M, bottom-left -> top-left -> centre -> top-right -> bottom-right.
fn mcorner(i: i32) -> vec3f {
  var c = vec3f(-0.62, -0.62, 0.0);
  if (i == 1) { c = vec3f(-0.62, 0.62, 0.0); }
  if (i == 2) { c = vec3f(0.0, -0.12, 0.0); }
  if (i == 3) { c = vec3f(0.62, 0.62, 0.0); }
  if (i == 4) { c = vec3f(0.62, -0.62, 0.0); }
  return c * 1.0 + vec3f(u.anchor * 1.5, 0.0, 0.0);
}

fn mpoint(u: f32) -> vec3f {
  let s = clamp(u, 0.0, 0.9999) * 4.0;
  let i = i32(floor(s));
  return mix(mcorner(i), mcorner(i + 1), fract(s));
}

fn sdm(p0: vec3f) -> f32 {
  let p = vec3f(p0.x, p0.y, p0.z * 1.9);
  var d = capsule(p, mcorner(0), mcorner(1), 0.17);
  d = min(d, capsule(p, mcorner(1), mcorner(2), 0.13));
  d = min(d, capsule(p, mcorner(2), mcorner(3), 0.13));
  d = min(d, capsule(p, mcorner(3), mcorner(4), 0.13));
  return d * 0.55;
}

fn map(p0: vec3f, t: f32, mk: f32, mp: vec3f) -> f32 {
  let p = p0 + 0.04 * sin(p0.zxy * 5.5 + vec3f(t * 0.9, t * 0.7, 0.0)) + 0.014 * sin(p0.yzx * 13.0 + vec3f(t * 1.7, 0.0, t * 1.3));
  let k = (0.18 + 0.34 * u.viscosity) * (1.0 - 0.65 * mk);
  let rs = 1.0 - 0.8 * mk;
  let n = i32(round(u.blobs));
  var d = 1000.0;
  for (var i: i32 = 0; i < 12; i++) {
    if (i >= n) { break; }
    let f = f32(i);
    let r = (0.19 + 0.14 * hash1(f + 3.0)) * rs;
    var c1 = bp(f, t);
    var c2 = bp(f, t - 1.4);
    var c3 = bp(f, t - 2.9);
    var c4 = bp(f, t - 4.6);
    if (u.mark > 0.0) {
      let tg = mpoint((f + 0.5) / max(u.blobs, 2.0));
      c1 = mix(c1, tg, mk);
      c2 = mix(c2, tg + vec3f(0.0, -0.1, 0.0), mk);
      c3 = mix(c3, tg + vec3f(0.0, -0.2, 0.0), mk);
      c4 = mix(c4, tg + vec3f(0.0, -0.32, 0.0), mk);
    }
    d = smin(d, length(p - c1) - r, k);
    d = smin(d, length(p - c2) - r * 0.72, k);
    d = smin(d, length(p - c3) - r * 0.48, k);
    d = smin(d, length(p - c4) - r * 0.3, k);
  }
  d = smin(d, length(p - mp) - 0.26, k);
  if (u.mark > 0.0) { d = smin(d, sdm(p) + (1.0 - mk) * 0.9, k * 0.8 + 0.02); }
  return d;
}

fn lobe(x: f32, c: f32, w: f32) -> f32 {
  return 1.0 - smoothstep(w * 0.25, w, abs(x - c));
}

// Fake studio HDRI: near-black room, a top soft box, two tall strips and a low bar.
fn env(r: vec3f) -> f32 {
  // soften = 0 keeps sw = sa = 1 exactly, so the hairline strip lights are unchanged.
  let sw = 1.0 + u.soften * 3.0;
  let sa = 1.0 / (1.0 + u.soften * 4.0);
  // The thinnest strip (the 0.025 line) is the worst seam, so it widens the most.
  let sw2 = 1.0 + u.soften * 9.0;
  let sa2 = 1.0 / (1.0 + u.soften * 5.0);
  // The brightest strip (gain 3.0) fills the most surface once widened, so it also dims the most.
  let sa0 = 1.0 / (1.0 + u.soften * 8.0);
  let front = smoothstep(-0.25, 0.35, r.z);
  var v = 0.02 + 0.07 * smoothstep(-0.7, 1.0, r.y);
  v += 0.4 * (1.0 - smoothstep(0.0, 1.1, length(r.xy - vec2f(0.1, 0.2)))) * front;
  v += 0.22 * lobe(r.x, 0.5, 0.45) * front * smoothstep(-0.8, 0.2, r.y);
  v += 1.1 * lobe(r.y, 0.3, 0.16) * (1.0 - front) * (1.0 - smoothstep(0.5, 1.0, abs(r.x)));
  v += 1.0 * smoothstep(0.55, 0.8, r.y) * (1.0 - smoothstep(0.2, 0.8, abs(r.x)));
  v += 3.0 * sa0 * lobe(r.x, 0.64, 0.075 * sw) * smoothstep(-0.55, 0.0, r.y) * front;
  v += 1.9 * sa * lobe(r.x, -0.72, 0.06 * sw) * smoothstep(-0.4, 0.1, r.y) * front;
  v += 1.3 * sa * lobe(r.y, -0.32, 0.07 * sw) * (1.0 - smoothstep(0.2, 0.9, abs(r.x))) * front;
  v += 0.9 * sa2 * lobe(r.y, 0.18, 0.025 * sw2) * (1.0 - smoothstep(0.3, 1.0, abs(r.x + 0.1))) * smoothstep(-0.5, 0.1, r.z);
  return v;
}

fn normalAt(p: vec3f, t: f32, mk: f32, mp: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0016;
  return normalize(
    e.xyy * map(p + e.xyy, t, mk, mp) +
    e.yyx * map(p + e.yyx, t, mk, mp) +
    e.yxy * map(p + e.yxy, t, mk, mp) +
    e.xxx * map(p + e.xxx, t, mk, mp));
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let asp = u.resolution.x / max(u.resolution.y, 1.0);
  let q = (uv - 0.5) * vec2f(asp, 1.0) * 2.0;
  let ro = vec3f(0.0, 0.0, 4.4);
  let rd = normalize(vec3f(q * 0.32, -1.0));
  let t = u.time * u.speed * mix(1.0, 0.38, u.viscosity);
  let mk = u.mark * smoothstep(3.0, 9.0, u.time);
  let idle = abs(u.mouse.x - 0.5) + abs(u.mouse.y - 0.5) < 0.002;
  let mw = (u.mouse - 0.5) * vec2f(asp, 1.0) * 2.0 * 4.4 * 0.32;
  let mp = select(vec3f(mw, 0.25), vec3f(9.0, 9.0, 0.0), idle);

  var col = vec3f(CANVAS);
  let bc = vec3f(u.anchor * 1.5, 0.0, 0.0);
  let oc = ro - bc;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - 11.0);
  if (h > 0.0) {
    let sh = sqrt(h);
    var d = max(-b - sh, 0.0);
    let dmax = -b + sh;
    var hit = false;
    for (var i: i32 = 0; i < 52; i++) {
      let m = map(ro + rd * d, t, mk, mp);
      if (m < 0.0015 * d) { hit = true; break; }
      d += m * 0.8;
      if (d > dmax) { break; }
    }
    if (hit) {
      let p = ro + rd * d;
      let n = normalAt(p, t, mk, mp);
      let ndv = clamp(dot(n, -rd), 0.0, 1.0);
      let r = reflect(rd, n);
      let fres = 0.72 + 0.28 * pow(1.0 - ndv, 4.0);
      var e = vec3f(env(r));
      if (u.dispersion > 0.0) {
        let tg = cross(n, rd) * u.dispersion * 0.11;
        e = vec3f(env(normalize(r + tg)), env(r), env(normalize(r - tg)));
      }
      let ao = clamp(0.5 + 0.5 * map(p + n * 0.35, t, mk, mp) / 0.35, 0.3, 1.0);
      col = e * fres * mix(0.35, 1.0, ao);
      let l1 = normalize(vec3f(0.55, 0.65, 0.55));
      let l2 = normalize(vec3f(-0.7, 0.25, 0.65));
      let s1 = pow(max(dot(r, l1), 0.0), 220.0);
      let s2 = pow(max(dot(r, l2), 0.0), 140.0);
      col += vec3f(1.0) * (s1 * 2.4 + s2 * 1.4) * u.specular * ao;
      col = col / (1.0 + col * 0.12);
      col = max(col, vec3f(0.0));
      col = pow(col, vec3f(0.92));
    }
  }
  col += (hashN(dot(uv, vec2f(913.0, 571.0)) + u.time) - 0.5) * 0.006;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
}

export function chromeFieldGlsl(_options?: ChromeFieldOptions): string {
  // Options are ignored: knobs travel as ShaderCanvas `values` (u_blobs, u_viscosity, …).
  return `const float CANVAS = 0.019607843;

// R1 low-discrepancy sequence for per-bead variation (identical on every GPU), plus a sin hash for the dither.
float hash1(float n) { return fract(n * 0.7548776662 + 0.5698402909); }
float hashN(float n) { return fract(sin(n * 127.1) * 43758.5453); }

vec3 bp(float f, float t) {
  float a = t * 0.27 + f * 0.3 + step(0.5, fract(f * 0.5)) * 2.4;
  return vec3(
    sin(a + 0.6 * sin(a * 0.37)) * 2.0 + u_anchor * 1.5,
    cos(a * 0.8 + 1.3 + 0.5 * sin(a * 0.5)) * 1.05 + 0.3 * sin(f * 3.1 + t * 0.2),
    sin(a * 1.3 + f) * 0.5);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float capsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

vec3 mcorner(int i) {
  vec3 c = vec3(-0.62, -0.62, 0.0);
  if (i == 1) c = vec3(-0.62, 0.62, 0.0);
  if (i == 2) c = vec3(0.0, -0.12, 0.0);
  if (i == 3) c = vec3(0.62, 0.62, 0.0);
  if (i == 4) c = vec3(0.62, -0.62, 0.0);
  return c * 1.0 + vec3(u_anchor * 1.5, 0.0, 0.0);
}

vec3 mpoint(float u) {
  float s = clamp(u, 0.0, 0.9999) * 4.0;
  int i = int(floor(s));
  return mix(mcorner(i), mcorner(i + 1), fract(s));
}

float sdm(vec3 p0) {
  vec3 p = vec3(p0.x, p0.y, p0.z * 1.9);
  float d = capsule(p, mcorner(0), mcorner(1), 0.17);
  d = min(d, capsule(p, mcorner(1), mcorner(2), 0.13));
  d = min(d, capsule(p, mcorner(2), mcorner(3), 0.13));
  d = min(d, capsule(p, mcorner(3), mcorner(4), 0.13));
  return d * 0.55;
}

float map(vec3 p0, float t, float mk, vec3 mp) {
  vec3 p = p0 + 0.04 * sin(p0.zxy * 5.5 + vec3(t * 0.9, t * 0.7, 0.0)) + 0.014 * sin(p0.yzx * 13.0 + vec3(t * 1.7, 0.0, t * 1.3));
  float k = (0.18 + 0.34 * u_viscosity) * (1.0 - 0.65 * mk);
  float rs = 1.0 - 0.8 * mk;
  int n = int(round(u_blobs));
  float d = 1000.0;
  for (int i = 0; i < 12; i++) {
    if (i >= n) break;
    float f = float(i);
    float r = (0.19 + 0.14 * hash1(f + 3.0)) * rs;
    vec3 c1 = bp(f, t);
    vec3 c2 = bp(f, t - 1.4);
    vec3 c3 = bp(f, t - 2.9);
    vec3 c4 = bp(f, t - 4.6);
    if (u_mark > 0.0) {
      vec3 tg = mpoint((f + 0.5) / max(u_blobs, 2.0));
      c1 = mix(c1, tg, mk);
      c2 = mix(c2, tg + vec3(0.0, -0.1, 0.0), mk);
      c3 = mix(c3, tg + vec3(0.0, -0.2, 0.0), mk);
      c4 = mix(c4, tg + vec3(0.0, -0.32, 0.0), mk);
    }
    d = smin(d, length(p - c1) - r, k);
    d = smin(d, length(p - c2) - r * 0.72, k);
    d = smin(d, length(p - c3) - r * 0.48, k);
    d = smin(d, length(p - c4) - r * 0.3, k);
  }
  d = smin(d, length(p - mp) - 0.26, k);
  if (u_mark > 0.0) d = smin(d, sdm(p) + (1.0 - mk) * 0.9, k * 0.8 + 0.02);
  return d;
}

float lobe(float x, float c, float w) {
  return 1.0 - smoothstep(w * 0.25, w, abs(x - c));
}

float env(vec3 r) {
  // soften = 0 keeps sw = sa = 1 exactly, so the hairline strip lights are unchanged.
  float sw = 1.0 + u_soften * 3.0;
  float sa = 1.0 / (1.0 + u_soften * 4.0);
  // The thinnest strip (the 0.025 line) is the worst seam, so it widens the most.
  float sw2 = 1.0 + u_soften * 9.0;
  float sa2 = 1.0 / (1.0 + u_soften * 5.0);
  // The brightest strip (gain 3.0) fills the most surface once widened, so it also dims the most.
  float sa0 = 1.0 / (1.0 + u_soften * 8.0);
  float front = smoothstep(-0.25, 0.35, r.z);
  float v = 0.02 + 0.07 * smoothstep(-0.7, 1.0, r.y);
  v += 0.4 * (1.0 - smoothstep(0.0, 1.1, length(r.xy - vec2(0.1, 0.2)))) * front;
  v += 0.22 * lobe(r.x, 0.5, 0.45) * front * smoothstep(-0.8, 0.2, r.y);
  v += 1.1 * lobe(r.y, 0.3, 0.16) * (1.0 - front) * (1.0 - smoothstep(0.5, 1.0, abs(r.x)));
  v += 1.0 * smoothstep(0.55, 0.8, r.y) * (1.0 - smoothstep(0.2, 0.8, abs(r.x)));
  v += 3.0 * sa0 * lobe(r.x, 0.64, 0.075 * sw) * smoothstep(-0.55, 0.0, r.y) * front;
  v += 1.9 * sa * lobe(r.x, -0.72, 0.06 * sw) * smoothstep(-0.4, 0.1, r.y) * front;
  v += 1.3 * sa * lobe(r.y, -0.32, 0.07 * sw) * (1.0 - smoothstep(0.2, 0.9, abs(r.x))) * front;
  v += 0.9 * sa2 * lobe(r.y, 0.18, 0.025 * sw2) * (1.0 - smoothstep(0.3, 1.0, abs(r.x + 0.1))) * smoothstep(-0.5, 0.1, r.z);
  return v;
}

vec3 normalAt(vec3 p, float t, float mk, vec3 mp) {
  vec2 e = vec2(1.0, -1.0) * 0.0016;
  return normalize(
    e.xyy * map(p + e.xyy, t, mk, mp) +
    e.yyx * map(p + e.yyx, t, mk, mp) +
    e.yxy * map(p + e.yxy, t, mk, mp) +
    e.xxx * map(p + e.xxx, t, mk, mp));
}

void main() {
  vec2 uv = v_uv;
  float asp = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 q = (uv - 0.5) * vec2(asp, 1.0) * 2.0;
  vec3 ro = vec3(0.0, 0.0, 4.4);
  vec3 rd = normalize(vec3(q * 0.32, -1.0));
  float t = u_time * u_speed * mix(1.0, 0.38, u_viscosity);
  float mk = u_mark * smoothstep(3.0, 9.0, u_time);
  bool idle = abs(u_mouse.x - 0.5) + abs(u_mouse.y - 0.5) < 0.002;
  vec2 mw = (u_mouse - 0.5) * vec2(asp, 1.0) * 2.0 * 4.4 * 0.32;
  vec3 mp = idle ? vec3(9.0, 9.0, 0.0) : vec3(mw, 0.25);

  vec3 col = vec3(CANVAS);
  vec3 bc = vec3(u_anchor * 1.5, 0.0, 0.0);
  vec3 oc = ro - bc;
  float b = dot(oc, rd);
  float h = b * b - (dot(oc, oc) - 11.0);
  if (h > 0.0) {
    float sh = sqrt(h);
    float d = max(-b - sh, 0.0);
    float dmax = -b + sh;
    bool hit = false;
    for (int i = 0; i < 52; i++) {
      float m = map(ro + rd * d, t, mk, mp);
      if (m < 0.0015 * d) { hit = true; break; }
      d += m * 0.8;
      if (d > dmax) break;
    }
    if (hit) {
      vec3 p = ro + rd * d;
      vec3 n = normalAt(p, t, mk, mp);
      float ndv = clamp(dot(n, -rd), 0.0, 1.0);
      vec3 r = reflect(rd, n);
      float fres = 0.72 + 0.28 * pow(1.0 - ndv, 4.0);
      vec3 e = vec3(env(r));
      if (u_dispersion > 0.0) {
        vec3 tg = cross(n, rd) * u_dispersion * 0.11;
        e = vec3(env(normalize(r + tg)), env(r), env(normalize(r - tg)));
      }
      float ao = clamp(0.5 + 0.5 * map(p + n * 0.35, t, mk, mp) / 0.35, 0.3, 1.0);
      col = e * fres * mix(0.35, 1.0, ao);
      vec3 l1 = normalize(vec3(0.55, 0.65, 0.55));
      vec3 l2 = normalize(vec3(-0.7, 0.25, 0.65));
      float s1 = pow(max(dot(r, l1), 0.0), 220.0);
      float s2 = pow(max(dot(r, l2), 0.0), 140.0);
      col += vec3(1.0) * (s1 * 2.4 + s2 * 1.4) * u_specular * ao;
      col = col / (1.0 + col * 0.12);
      col = max(col, vec3(0.0));
      col = pow(col, vec3(0.92));
    }
  }
  col += (hashN(dot(uv, vec2(913.0, 571.0)) + u_time) - 0.5) * 0.006;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
}
