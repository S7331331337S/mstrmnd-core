/**
 * Fragment-only chrome field, written against the shared show_shader contract
 * in lib/shader/spec.ts (host supplies vs_main / uniforms).
 *
 * UV is (0,0) bottom-left, y up. Pointer is u.mouse in 0..1, y up.
 * film / speed are baked as constants so live controls remount the iframe
 * without extending the uniform block.
 */

function num(n: number): string {
  if (!Number.isFinite(n)) return "1.0";
  const s = n.toFixed(4);
  return s.includes(".") ? s : `${s}.0`;
}

export function chromeFieldWgsl(film = 1.35, speed = 1): string {
  return `const filmAmount: f32 = ${num(film)};
const flowSpeed: f32 = ${num(speed)};
const CANVAS = vec3f(0.019607843, 0.019607843, 0.019607843);
const CHROME = vec3f(0.8470588, 0.8470588, 0.8470588);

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

fn spectrum(t: f32) -> vec3f {
  let x = fract(t);
  let r = smoothstep(0.15, 0.0, abs(x - 0.0)) + smoothstep(0.15, 0.0, abs(x - 1.0));
  let a = smoothstep(0.16, 0.0, abs(x - 0.16));
  let g = smoothstep(0.16, 0.0, abs(x - 0.36));
  let c = smoothstep(0.16, 0.0, abs(x - 0.55));
  let b = smoothstep(0.16, 0.0, abs(x - 0.72));
  let v = smoothstep(0.16, 0.0, abs(x - 0.88));
  return r * vec3f(1.0, 0.3, 0.42)
    + a * vec3f(1.0, 0.675, 0.0)
    + g * vec3f(0.0, 1.0, 0.64)
    + c * vec3f(0.0, 0.82, 1.0)
    + b * vec3f(0.22, 0.35, 1.0)
    + v * vec3f(0.48, 0.2, 1.0);
}

fn liquid(p: vec2f, t: f32) -> f32 {
  let c1 = vec2f(0.18 * sin(t * 0.31), 0.22 * cos(t * 0.27));
  let c2 = vec2f(-0.38 + 0.14 * cos(t * 0.23), 0.16 * sin(t * 0.29));
  let c3 = vec2f(0.32 * sin(t * 0.19 + 1.7), -0.34 + 0.12 * cos(t * 0.21));
  let c4 = vec2f(-0.08 * cos(t * 0.17 + 0.9), 0.42 * sin(t * 0.13 + 0.4));
  var f = 0.0;
  f += 0.46 / (length(p - c1) + 0.07);
  f += 0.34 / (length(p - c2) + 0.08);
  f += 0.30 / (length(p - c3) + 0.08);
  f += 0.22 / (length(p - c4) + 0.1);
  f += 0.16 * fbm(p * 2.2 + vec2f(t * 0.15, -t * 0.11));
  return f;
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = u.resolution.x / max(u.resolution.y, 1.0);
  var st = vec2f((uv.x - 0.5) * aspect, uv.y - 0.5);
  let t = u.time * 0.22 * max(flowSpeed, 0.001);
  let lamp = vec2f(u.mouse.x * 2.0 - 1.0, u.mouse.y * 2.0 - 1.0);
  let warp = vec2f(
    fbm(st * 1.4 + vec2f(t * 0.25, -t * 0.18)),
    fbm(st * 1.4 + vec2f(-t * 0.16, t * 0.21) + 17.0),
  );
  let p = st * 1.15 + (warp - 0.5) * 0.42;
  let e = 0.006;
  let h = liquid(p, t);
  let hx = liquid(p + vec2f(e, 0.0), t);
  let hy = liquid(p + vec2f(0.0, e), t);
  let n = normalize(vec3f(h - hx, h - hy, 0.28));
  let lightDir = normalize(vec3f(lamp.x * 0.7, lamp.y * 0.5 + 0.35, 0.9));
  let view = vec3f(0.0, 0.0, 1.0);
  let ndotl = max(dot(n, lightDir), 0.0);
  let refl = reflect(-lightDir, n);
  let spec = pow(max(dot(refl, view), 0.0), 48.0);
  let specHot = pow(max(dot(refl, view), 0.0), 160.0);
  let fresnel = pow(1.0 - max(dot(n, view), 0.0), 2.6);
  let body = smoothstep(1.05, 1.85, h);
  let edge = smoothstep(0.9, 1.35, h) * (1.0 - smoothstep(1.55, 2.3, h));
  var col = CANVAS;
  let metal = mix(CANVAS, CHROME * 0.2, body);
  col = metal * (0.12 + ndotl * 0.9);
  col += CHROME * spec * 0.55 * body;
  col += vec3f(0.96, 0.96, 0.97) * specHot * body;
  col += CHROME * fresnel * 0.16 * body;
  let film = spectrum(fresnel * 1.4 + n.x * 0.35 + h * 0.15 + u.time * 0.025);
  let filmAmt = max(filmAmount, 0.0);
  col += film * (fresnel * 0.42 * body * filmAmt + edge * 0.38 * filmAmt + spec * 0.16 * body * filmAmt);
  col += film * 0.08 * body * filmAmt;
  col = mix(CANVAS, col, smoothstep(0.85, 1.55, h));
  let vig = smoothstep(1.35, 0.25, length(st));
  col *= 0.78 + 0.22 * vig;
  col += (hash21(uv * u.resolution + u.time) - 0.5) * 0.02;
  col = pow(max(col, vec3f(0.0)), vec3f(0.92));
  return vec4f(col, 1.0);
}
`;
}

export function chromeFieldGlsl(film = 1.35, speed = 1): string {
  return `const float filmAmount = ${num(film)};
const float flowSpeed = ${num(speed)};
const vec3 CANVAS = vec3(0.019607843);
const vec3 CHROME = vec3(0.8470588);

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
  float x = fract(t);
  float r = smoothstep(0.15, 0.0, abs(x - 0.0)) + smoothstep(0.15, 0.0, abs(x - 1.0));
  float a = smoothstep(0.16, 0.0, abs(x - 0.16));
  float g = smoothstep(0.16, 0.0, abs(x - 0.36));
  float c = smoothstep(0.16, 0.0, abs(x - 0.55));
  float b = smoothstep(0.16, 0.0, abs(x - 0.72));
  float v = smoothstep(0.16, 0.0, abs(x - 0.88));
  return r * vec3(1.0, 0.3, 0.42)
    + a * vec3(1.0, 0.675, 0.0)
    + g * vec3(0.0, 1.0, 0.64)
    + c * vec3(0.0, 0.82, 1.0)
    + b * vec3(0.22, 0.35, 1.0)
    + v * vec3(0.48, 0.2, 1.0);
}

float liquid(vec2 p, float t) {
  vec2 c1 = vec2(0.18 * sin(t * 0.31), 0.22 * cos(t * 0.27));
  vec2 c2 = vec2(-0.38 + 0.14 * cos(t * 0.23), 0.16 * sin(t * 0.29));
  vec2 c3 = vec2(0.32 * sin(t * 0.19 + 1.7), -0.34 + 0.12 * cos(t * 0.21));
  vec2 c4 = vec2(-0.08 * cos(t * 0.17 + 0.9), 0.42 * sin(t * 0.13 + 0.4));
  float f = 0.0;
  f += 0.46 / (length(p - c1) + 0.07);
  f += 0.34 / (length(p - c2) + 0.08);
  f += 0.30 / (length(p - c3) + 0.08);
  f += 0.22 / (length(p - c4) + 0.1);
  f += 0.16 * fbm(p * 2.2 + vec2(t * 0.15, -t * 0.11));
  return f;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 st = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float t = u_time * 0.22 * max(flowSpeed, 0.001);
  vec2 lamp = vec2(u_mouse.x * 2.0 - 1.0, u_mouse.y * 2.0 - 1.0);
  vec2 warp = vec2(
    fbm(st * 1.4 + vec2(t * 0.25, -t * 0.18)),
    fbm(st * 1.4 + vec2(-t * 0.16, t * 0.21) + 17.0)
  );
  vec2 p = st * 1.15 + (warp - 0.5) * 0.42;
  float e = 0.006;
  float h = liquid(p, t);
  float hx = liquid(p + vec2(e, 0.0), t);
  float hy = liquid(p + vec2(0.0, e), t);
  vec3 n = normalize(vec3(h - hx, h - hy, 0.28));
  vec3 lightDir = normalize(vec3(lamp.x * 0.7, lamp.y * 0.5 + 0.35, 0.9));
  vec3 view = vec3(0.0, 0.0, 1.0);
  float ndotl = max(dot(n, lightDir), 0.0);
  vec3 refl = reflect(-lightDir, n);
  float spec = pow(max(dot(refl, view), 0.0), 48.0);
  float specHot = pow(max(dot(refl, view), 0.0), 160.0);
  float fresnel = pow(1.0 - max(dot(n, view), 0.0), 2.6);
  float body = smoothstep(1.05, 1.85, h);
  float edge = smoothstep(0.9, 1.35, h) * (1.0 - smoothstep(1.55, 2.3, h));
  vec3 metal = mix(CANVAS, CHROME * 0.2, body);
  vec3 col = metal * (0.12 + ndotl * 0.9);
  col += CHROME * spec * 0.55 * body;
  col += vec3(0.96, 0.96, 0.97) * specHot * body;
  col += CHROME * fresnel * 0.16 * body;
  vec3 film = spectrum(fresnel * 1.4 + n.x * 0.35 + h * 0.15 + u_time * 0.025);
  float filmAmt = max(filmAmount, 0.0);
  col += film * (fresnel * 0.42 * body * filmAmt + edge * 0.38 * filmAmt + spec * 0.16 * body * filmAmt);
  col += film * 0.08 * body * filmAmt;
  col = mix(CANVAS, col, smoothstep(0.85, 1.55, h));
  float vig = smoothstep(1.35, 0.25, length(st));
  col *= 0.78 + 0.22 * vig;
  col += (hash21(uv * u_resolution + u_time) - 0.5) * 0.02;
  col = pow(max(col, vec3(0.0)), vec3(0.92));
  fragColor = vec4(col, 1.0);
}
`;
}
