/**
 * Liquid-chrome field, GLSL ES 3.00.
 *
 * A warped fbm height field is the metal's surface. Lighting is a monochrome
 * mercury response: a procedural studio environment reflected in the normal,
 * a tight specular, and a high fresnel so silhouettes read as polished chrome
 * on near-black. uFringe (default 0) brings a thin-film spectrum back at the
 * grazing edges only; at 1 the colourful presets return.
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
uniform float uFringe;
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

  vec2 q = vec2(
    fbm(p * 0.9 + vec2(0.0, t * 0.15)),
    fbm(p * 0.9 + vec2(5.2, 1.3) - vec2(t * 0.12, 0.0))
  );
  vec2 w = p * 1.1 + 1.7 * (q - 0.5);
  vec2 drift = vec2(t * 0.05, -t * 0.08);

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

  float detail = fbm(w * 2.6 + drift * 1.7 + 11.0);
  float thick = uThickness * (0.4 + 3.0 * h + 1.4 * detail);
  float path = thick / max(n.z, 0.35);

  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 R = reflect(-V, n);

  // Procedural studio: a bright window, a soft fill, a dim floor bounce.
  float env = 0.06;
  env += 1.25 * smoothstep(0.22, 0.0, length(R.xy - vec2(-0.32, 0.48)));
  env += 0.45 * smoothstep(0.55, 0.0, length(R.xy - vec2(0.52, 0.18)));
  env += 0.22 * pow(max(R.y, 0.0), 2.0);
  env += 0.10 * smoothstep(0.35, 0.0, length(R.xy - vec2(-0.05, -0.55)));

  float fres = mix(0.72, 1.0, pow(1.0 - max(n.z, 0.0), 5.0));
  float ao = mix(0.42, 1.0, smoothstep(0.18, 0.82, h));

  vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(n, H), 0.0), 64.0);
  float lobe = pow(max(dot(n, H), 0.0), 14.0);

  // Monochrome mercury on near-black. Saturation is held at zero until fringe.
  vec3 mercury = vec3(0.74, 0.745, 0.76);
  vec3 chrome = mercury * env * fres * ao;
  chrome += vec3(0.96, 0.965, 0.98) * spec * 0.95;
  chrome += mercury * lobe * 0.18;
  chrome *= 0.35 + 0.75 * uIntensity;

  vec3 base = vec3(0.012, 0.012, 0.014);
  vec3 col = mix(base, chrome, clamp(0.2 + uIntensity * 0.9, 0.0, 1.0));

  // Optional spectral fringe: rainbow only on grazing edges, scaled by uFringe.
  vec3 film = spectrum(path * 1.35 + (1.0 - n.z) * 5.0);
  float tilt = 1.0 - n.z;
  float edge = smoothstep(0.02, 0.22, tilt);
  float cover = clamp(edge * 0.8 + smoothstep(0.55, 0.78, h) * 0.5, 0.0, 1.0);
  float fringeAmt = uFringe * (0.12 + 0.88 * mix(cover, edge, 0.55));
  col = mix(col, film * (0.35 + 0.75 * env), fringeAmt);
  col.r += spec * uFringe * 0.06;
  col.b -= spec * uFringe * 0.04;

  float vig = smoothstep(1.25, 0.25, length(uv * vec2(0.9, 1.1)));
  col *= mix(0.5, 1.0, vig);

  vec3 srgb = toSrgb(col);
  float g = hash21(gl_FragCoord.xy + floor(t * 24.0)) - 0.5;
  srgb += g * uGrain * 0.07;
  outColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;
