/**
 * Thin-film interference field, GLSL ES 3.00.
 *
 * A warped fbm height field is the film's thickness. Optical path length
 * (thickness over the cosine of the viewing angle) picks a position on a closed
 * spectrum lookup table, which is built from OKLCH stops on the CPU
 * (lib/lab/oklch.ts). The cursor adds a smooth bump to the height field, which
 * tilts the normal and shifts the bands around it. The base stays near-black;
 * film colour is a coverage mask on top of it.
 *
 * Keep this string free of backticks and ${}: "Copy as component" embeds it
 * verbatim in a template literal.
 */

export const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FRAG = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform float uPointer;
uniform float uThickness;
uniform float uGrain;
uniform float uRefraction;
uniform float uIntensity;
uniform vec3 uLut[16];

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v / 0.875;
}

vec3 spectrum(float u) {
  float x = fract(u) * 16.0;
  int i0 = int(floor(x)) & 15;
  int i1 = (i0 + 1) & 15;
  return mix(uLut[i0], uLut[i1], fract(x));
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec2 p = uv * 1.35 + vec2(0.7, 0.4);
  float t = uTime;

  // Domain warp: slow, two fields drifting in opposite directions.
  vec2 q = vec2(
    fbm(p * 0.9 + vec2(0.0, t * 0.15)),
    fbm(p * 0.9 + vec2(5.2, 1.3) - vec2(t * 0.12, 0.0))
  );
  vec2 w = p * 1.1 + 1.7 * (q - 0.5);
  vec2 drift = vec2(t * 0.05, -t * 0.08);

  // Cursor bump in screen space, smooth so it reads as a lens, not a dent.
  vec2 d0 = uv - uMouse;
  float bump0 = uRefraction * uPointer * 0.55 * exp(-dot(d0, d0) / 0.06);

  float e = 0.012;
  float h = fbm(w + drift) + bump0;
  vec2 dx = uv + vec2(e, 0.0) / 1.35 - uMouse;
  vec2 dy = uv + vec2(0.0, e) / 1.35 - uMouse;
  float hx = fbm(w + vec2(e, 0.0) * 1.1 + drift) + uRefraction * uPointer * 0.55 * exp(-dot(dx, dx) / 0.06);
  float hy = fbm(w + vec2(0.0, e) * 1.1 + drift) + uRefraction * uPointer * 0.55 * exp(-dot(dy, dy) / 0.06);

  float k = 0.9 + 0.5 * uRefraction;
  vec3 n = normalize(vec3(-(hx - h) / e * 0.16 * k, -(hy - h) / e * 0.16 * k, 1.0));

  // Optical path length: thickness over cos(theta). Bands live where it changes.
  float detail = fbm(w * 2.6 + drift * 1.7 + 11.0);
  float thick = uThickness * (0.4 + 3.0 * h + 1.4 * detail);
  float path = thick / max(n.z, 0.35);
  vec3 film = spectrum(path * 1.35 + (1.0 - n.z) * 5.0);

  // Coverage: tilted regions and thin ridges carry film; the rest stays dark.
  float tilt = 1.0 - n.z;
  float cover = smoothstep(0.02, 0.12, tilt) * 0.8 + smoothstep(0.55, 0.78, h) * 0.5;
  cover = clamp(cover, 0.0, 1.0) * pow(uIntensity, 1.5);

  vec3 base = vec3(0.0015);
  vec3 col = base + film * cover * 0.78;

  // Platinum sheen on the tilted facets.
  vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
  float sheen = pow(max(dot(n, L), 0.0), 40.0);
  col += vec3(0.72, 0.72, 0.74) * sheen * 0.16 * (0.4 + uIntensity);

  // Vignette keeps edges and corners dark so overlay copy has room.
  float vig = smoothstep(1.25, 0.25, length(uv * vec2(0.9, 1.1)));
  col *= mix(0.5, 1.0, vig);

  vec3 srgb = toSrgb(col);
  float g = hash21(gl_FragCoord.xy + floor(t * 24.0)) - 0.5;
  srgb += g * uGrain * 0.07;
  outColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;
