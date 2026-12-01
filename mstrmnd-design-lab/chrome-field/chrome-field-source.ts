/**
 * Fragment-only chrome field, written against the shared show_shader contract
 * in lib/shader/spec.ts (host supplies vs_main / uniforms).
 *
 * UV is (0,0) bottom-left, y up. Pointer is u.mouse in 0..1, y up.
 * film / speed are baked as constants so live controls remount the iframe
 * without extending the uniform block.
 *
 * Thin-film bands walk the equal-L spectrum (red, amber, mint, cyan, violet)
 * so a still frame shows the full prism against black.
 */

function num(n: number): string {
  if (!Number.isFinite(n)) return "1.0";
  const s = n.toFixed(4);
  return s.includes(".") ? s : `${s}.0`;
}

export function chromeFieldWgsl(film = 1.85, speed = 1): string {
  return `const filmAmount: f32 = ${num(film)};
const flowSpeed: f32 = ${num(speed)};
const CANVAS = vec3f(0.019607843, 0.019607843, 0.019607843);
const CHROME = vec3f(0.8470588, 0.8470588, 0.8470588);
const RED = vec3f(0.97647, 0.50588, 0.52941);
const AMBER = vec3f(0.87451, 0.61176, 0.16471);
const MINT = vec3f(0.19216, 0.78431, 0.51373);
const CYAN = vec3f(0.18824, 0.73725, 0.88235);
const VIOLET = vec3f(0.63922, 0.61961, 0.97647);

fn hash21(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
    u.y,
  );
}

fn fbm(p0: vec2f) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec2f(11.2, 8.3);
    a *= 0.5;
  }
  return s;
}

// Equal-L prism path: red → amber → mint → cyan → violet → red.
fn spectrum(t: f32) -> vec3f {
  let s = fract(t) * 5.0;
  let f = fract(s);
  let w = f * f * (3.0 - 2.0 * f);
  let i = i32(floor(s));
  if (i == 0) { return mix(RED, AMBER, w); }
  if (i == 1) { return mix(AMBER, MINT, w); }
  if (i == 2) { return mix(MINT, CYAN, w); }
  if (i == 3) { return mix(CYAN, VIOLET, w); }
  return mix(VIOLET, RED, w);
}

fn liquid(p: vec2f, t: f32) -> f32 {
  let c1 = vec2f(0.16 * sin(t * 0.31), 0.18 * cos(t * 0.27));
  let c2 = vec2f(-0.34 + 0.14 * cos(t * 0.23), 0.14 * sin(t * 0.29));
  let c3 = vec2f(0.30 * sin(t * 0.19 + 1.7), -0.28 + 0.12 * cos(t * 0.21));
  let c4 = vec2f(-0.06 * cos(t * 0.17 + 0.9), 0.34 * sin(t * 0.13 + 0.4));
  var f = 0.0;
  f += 0.62 / (length(p - c1) + 0.055);
  f += 0.48 / (length(p - c2) + 0.06);
  f += 0.42 / (length(p - c3) + 0.06);
  f += 0.32 / (length(p - c4) + 0.08);
  f += 0.2 * fbm(p * 2.0 + vec2f(t * 0.15, -t * 0.11));
  return f;
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = u.resolution.x / max(u.resolution.y, 1.0);
  var st = vec2f((uv.x - 0.5) * aspect, uv.y - 0.5);
  let t = u.time * 0.22 * max(flowSpeed, 0.001);
  let lamp = vec2f(u.mouse.x * 2.0 - 1.0, u.mouse.y * 2.0 - 1.0);
  let warp = vec2f(
    fbm(st * 1.3 + vec2f(t * 0.25, -t * 0.18)),
    fbm(st * 1.3 + vec2f(-t * 0.16, t * 0.21) + 17.0),
  );
  let p = st * 0.92 + (warp - 0.5) * 0.46;
  let e = 0.006;
  let h = liquid(p, t);
  let hx = liquid(p + vec2f(e, 0.0), t);
  let hy = liquid(p + vec2f(0.0, e), t);
  let n = normalize(vec3f(h - hx, h - hy, 0.26));
  let lightDir = normalize(vec3f(lamp.x * 0.7, lamp.y * 0.5 + 0.35, 0.9));
  let view = vec3f(0.0, 0.0, 1.0);
  let ndotl = max(dot(n, lightDir), 0.0);
  let ndotv = max(dot(n, view), 0.0);
  let refl = reflect(-lightDir, n);
  let spec = pow(max(dot(refl, view), 0.0), 42.0);
  let specHot = pow(max(dot(refl, view), 0.0), 140.0);
  let fresnel = pow(1.0 - ndotv, 2.4);
  let body = smoothstep(1.05, 1.9, h);
  let edge = smoothstep(0.88, 1.35, h) * (1.0 - smoothstep(1.55, 2.25, h));
  let filmAmt = max(filmAmount, 0.0);

  // Optical path through a varying oil film. High-frequency equal-L fringes
  // so a still frame shows red, amber, mint, cyan and violet on black.
  let thick = 0.38 + 0.5 * smoothstep(0.55, 1.95, h) + 0.22 * fbm(p * 2.6 + t * 0.16);
  let path = thick * (1.15 + 1.7 * fresnel) * 6.2 + length(st) * 1.35 + u.time * 0.045 * max(flowSpeed, 0.001);
  let film = spectrum(path);
  let ring = pow(0.5 + 0.5 * cos(path * 6.283185 * 5.0), 1.25);

  var col = CANVAS;
  let metal = mix(CANVAS, CHROME * 0.2, body);
  col = metal * (0.08 + ndotl * 0.72);
  col += CHROME * spec * 0.48 * body;
  col += vec3f(0.96, 0.97, 0.99) * specHot * body;

  let filmMask = (0.22 * body + 1.05 * edge + 0.45 * fresnel * body) * ring;
  col += film * filmMask * filmAmt;
  col += film * 0.1 * body * filmAmt;
  col += spectrum(path + 0.18) * specHot * 0.75 * filmAmt;

  let dir = normalize(vec2f(0.92, 0.38 + 0.12 * sin(t * 0.7)));
  let sl = dot(st, dir);
  let streak = pow(smoothstep(0.66, 0.93, fbm(vec2f(sl * 8.0, st.y * 0.5 - t * 0.22))), 1.6)
    * smoothstep(1.15, 0.25, length(st * vec2f(0.85, 1.0)));
  col += spectrum(sl * 0.85 + path * 0.12) * streak * 0.7 * filmAmt;

  let cover = clamp(body * 0.95 + edge + streak * 0.65, 0.0, 1.0);
  col = mix(CANVAS, col, cover);
  let vig = smoothstep(1.5, 0.25, length(st));
  col *= 0.9 + 0.1 * vig;
  col += (hash21(uv * u.resolution + u.time) - 0.5) * 0.012;
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  col = pow(col, vec3f(0.95));
  return vec4f(col, 1.0);
}
`;
}

export function chromeFieldGlsl(film = 1.85, speed = 1): string {
  return `const float filmAmount = ${num(film)};
const float flowSpeed = ${num(speed)};
const vec3 CANVAS = vec3(0.019607843);
const vec3 CHROME = vec3(0.8470588);
const vec3 RED = vec3(0.97647, 0.50588, 0.52941);
const vec3 AMBER = vec3(0.87451, 0.61176, 0.16471);
const vec3 MINT = vec3(0.19216, 0.78431, 0.51373);
const vec3 CYAN = vec3(0.18824, 0.73725, 0.88235);
const vec3 VIOLET = vec3(0.63922, 0.61961, 0.97647);

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec2(11.2, 8.3);
    a *= 0.5;
  }
  return s;
}

vec3 spectrum(float t) {
  float s = fract(t) * 5.0;
  float f = fract(s);
  float w = f * f * (3.0 - 2.0 * f);
  int i = int(floor(s));
  if (i == 0) return mix(RED, AMBER, w);
  if (i == 1) return mix(AMBER, MINT, w);
  if (i == 2) return mix(MINT, CYAN, w);
  if (i == 3) return mix(CYAN, VIOLET, w);
  return mix(VIOLET, RED, w);
}

float liquid(vec2 p, float t) {
  vec2 c1 = vec2(0.16 * sin(t * 0.31), 0.18 * cos(t * 0.27));
  vec2 c2 = vec2(-0.34 + 0.14 * cos(t * 0.23), 0.14 * sin(t * 0.29));
  vec2 c3 = vec2(0.30 * sin(t * 0.19 + 1.7), -0.28 + 0.12 * cos(t * 0.21));
  vec2 c4 = vec2(-0.06 * cos(t * 0.17 + 0.9), 0.34 * sin(t * 0.13 + 0.4));
  float f = 0.0;
  f += 0.62 / (length(p - c1) + 0.055);
  f += 0.48 / (length(p - c2) + 0.06);
  f += 0.42 / (length(p - c3) + 0.06);
  f += 0.32 / (length(p - c4) + 0.08);
  f += 0.2 * fbm(p * 2.0 + vec2(t * 0.15, -t * 0.11));
  return f;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 st = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float t = u_time * 0.22 * max(flowSpeed, 0.001);
  vec2 lamp = vec2(u_mouse.x * 2.0 - 1.0, u_mouse.y * 2.0 - 1.0);
  vec2 warp = vec2(
    fbm(st * 1.3 + vec2(t * 0.25, -t * 0.18)),
    fbm(st * 1.3 + vec2(-t * 0.16, t * 0.21) + 17.0)
  );
  vec2 p = st * 0.92 + (warp - 0.5) * 0.46;
  float e = 0.006;
  float h = liquid(p, t);
  float hx = liquid(p + vec2(e, 0.0), t);
  float hy = liquid(p + vec2(0.0, e), t);
  vec3 n = normalize(vec3(h - hx, h - hy, 0.26));
  vec3 lightDir = normalize(vec3(lamp.x * 0.7, lamp.y * 0.5 + 0.35, 0.9));
  vec3 view = vec3(0.0, 0.0, 1.0);
  float ndotl = max(dot(n, lightDir), 0.0);
  float ndotv = max(dot(n, view), 0.0);
  vec3 refl = reflect(-lightDir, n);
  float spec = pow(max(dot(refl, view), 0.0), 42.0);
  float specHot = pow(max(dot(refl, view), 0.0), 140.0);
  float fresnel = pow(1.0 - ndotv, 2.4);
  float body = smoothstep(1.05, 1.9, h);
  float edge = smoothstep(0.88, 1.35, h) * (1.0 - smoothstep(1.55, 2.25, h));
  float filmAmt = max(filmAmount, 0.0);

  float thick = 0.38 + 0.5 * smoothstep(0.55, 1.95, h) + 0.22 * fbm(p * 2.6 + t * 0.16);
  float path = thick * (1.15 + 1.7 * fresnel) * 6.2 + length(st) * 1.35 + u_time * 0.045 * max(flowSpeed, 0.001);
  vec3 film = spectrum(path);
  float ring = pow(0.5 + 0.5 * cos(path * 6.283185 * 5.0), 1.25);

  vec3 metal = mix(CANVAS, CHROME * 0.2, body);
  vec3 col = metal * (0.08 + ndotl * 0.72);
  col += CHROME * spec * 0.48 * body;
  col += vec3(0.96, 0.97, 0.99) * specHot * body;
  float filmMask = (0.22 * body + 1.05 * edge + 0.45 * fresnel * body) * ring;
  col += film * filmMask * filmAmt;
  col += film * 0.1 * body * filmAmt;
  col += spectrum(path + 0.18) * specHot * 0.75 * filmAmt;

  vec2 dir = normalize(vec2(0.92, 0.38 + 0.12 * sin(t * 0.7)));
  float sl = dot(st, dir);
  float streak = pow(smoothstep(0.66, 0.93, fbm(vec2(sl * 8.0, st.y * 0.5 - t * 0.22))), 1.6)
    * smoothstep(1.15, 0.25, length(st * vec2(0.85, 1.0)));
  col += spectrum(sl * 0.85 + path * 0.12) * streak * 0.7 * filmAmt;

  float cover = clamp(body * 0.95 + edge + streak * 0.65, 0.0, 1.0);
  col = mix(CANVAS, col, cover);
  float vig = smoothstep(1.5, 0.25, length(st));
  col *= 0.9 + 0.1 * vig;
  col += (hash21(uv * u_resolution + u_time) - 0.5) * 0.012;
  col = clamp(col, vec3(0.0), vec3(1.0));
  col = pow(col, vec3(0.95));
  fragColor = vec4(col, 1.0);
}
`;
}
