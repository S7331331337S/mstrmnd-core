import type { ChromeFieldHandle, ChromeFieldPointer } from "./types";

const VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// Same liquid-chrome field as chrome-field.wgsl, for machines without WebGPU.
const FRAG = `#version 300 es
precision highp float;
uniform float time;
uniform vec2 pointer;
uniform vec2 resolution;
in vec2 vUv;
out vec4 fragColor;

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
  float aspect = resolution.x / max(resolution.y, 1.0);
  vec2 st = vec2((vUv.x - 0.5) * aspect, 0.5 - vUv.y);
  float t = time * 0.22;
  vec2 lamp = vec2(pointer.x * 2.0 - 1.0, 1.0 - pointer.y * 2.0);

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

  vec3 col = CANVAS;
  vec3 metal = mix(CANVAS, CHROME * 0.2, body);
  col = metal * (0.12 + ndotl * 0.9);
  col += CHROME * spec * 0.55 * body;
  col += vec3(0.96, 0.96, 0.97) * specHot * body;
  col += CHROME * fresnel * 0.16 * body;

  vec3 film = spectrum(fresnel * 1.4 + n.x * 0.35 + h * 0.15 + time * 0.025);
  col += film * (fresnel * 0.28 * body + edge * 0.22 + spec * 0.1 * body);

  col = mix(CANVAS, col, smoothstep(0.85, 1.55, h));

  float vig = smoothstep(1.35, 0.25, length(st));
  col *= 0.78 + 0.22 * vig;
  col += (hash21(vUv * resolution + time) - 0.5) * 0.02;
  col = pow(max(col, vec3(0.0)), vec3(0.92));
  fragColor = vec4(col, 1.0);
}`;

const FRAME_MS = 1000 / 24;
const MAX_DPR = 1.5;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("webgl shader alloc failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "compile failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

export function createWebGlChromeField(
  canvas: HTMLCanvasElement,
  getPointer: () => ChromeFieldPointer,
): ChromeFieldHandle {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) throw new Error("webgl2 unavailable");

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!program) throw new Error("webgl program alloc failed");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "link failed";
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error(log);
  }
  gl.useProgram(program);
  const uTime = gl.getUniformLocation(program, "time");
  const uPointer = gl.getUniformLocation(program, "pointer");
  const uResolution = gl.getUniformLocation(program, "resolution");
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  let frame = 0;
  let disposed = false;
  let paused = false;
  let last = 0;
  const start = performance.now();

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
  };

  const draw = (now: number) => {
    if (disposed) return;
    frame = requestAnimationFrame(draw);
    if (paused) return;
    if (now - last < FRAME_MS) return;
    last = now;
    resize();
    const pointer = getPointer();
    gl.uniform1f(uTime, (now - start) / 1000);
    gl.uniform2f(uPointer, pointer.x, pointer.y);
    gl.uniform2f(uResolution, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  frame = requestAnimationFrame(draw);

  return {
    backend: "webgl2" as const,
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      last = 0;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteVertexArray(vao);
    },
  };
}
