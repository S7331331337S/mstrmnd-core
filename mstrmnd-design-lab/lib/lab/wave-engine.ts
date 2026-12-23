/**
 * Wave Tank renderer. Loaded only on /lab/wave-studio via a dynamic import (route-only chunk).
 * Supports two simulation modes:
 * 1. Ripple — clean-room 2D wave-equation CPU solver in lib/lab/wave-studio.ts (NEAREST + bicubic RG8 decode).
 * 2. Swell  — vendored 5,970 B ocean.wasm v128 SIMD FFT cascades in lib/lab/ocean-wasm.ts (RGBA16F float texture).
 */
import { ASPECT, GRID_H, GRID_W, SIM_DT, WaveField, encodeField, renderRGBA, type WaveParams } from "@/lib/lab/wave-studio";
import {
  OCEAN_DEFAULT_TIME_MS,
  OCEAN_GRID,
  OCEAN_LOOP_MS,
  packSwellField,
  renderSwellRGBA,
  type OceanFrame,
  type OceanWasmRunner,
} from "@/lib/lab/ocean-wasm";

export type RendererKind = "webgl2" | "canvas2d";
export type SimMode = "ripple" | "swell";

export interface Renderer {
  kind: RendererKind;
  draw(field: WaveField, p: WaveParams): void;
  drawSwell(packed: Float32Array, gw: number, gh: number, p: WaveParams): void;
  dispose(): void;
}

const VERT = "#version 300 es\nin vec2 a; out vec2 vUv; void main(){ vUv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }";

const FRAG = "#version 300 es\nprecision highp float;\nin vec2 vUv; out vec4 o;\nuniform sampler2D uH; uniform float uSpec; uniform float uFringe;\nconst float GW = " + GRID_W.toFixed(1) + ";\nconst float ASP = " + ASPECT.toFixed(6) + ";\nconst int GW_I = " + GRID_W + ";\nconst int GH_I = " + GRID_H + ";\n" + [
"float decodeTexel(ivec2 p){",
"  ivec2 q = clamp(p, ivec2(0), ivec2(GW_I - 1, GH_I - 1));",
"  vec4 c = texelFetch(uH, q, 0);",
"  float hi = floor(c.r * 255.0 + 0.5);",
"  float lo = floor(c.g * 255.0 + 0.5);",
"  return ((hi * 256.0 + lo) / 65535.0) * 8.0 - 4.0;",
"}",
"float samp(vec2 uv){",
"  // Manual reconstruction: decode each neighbouring RG8 texel to a full 16-bit height FIRST (NEAREST texture),",
"  // then reconstruct with bicubic Catmull-Rom (C1, so slopes have no grid-cell creases or byte-carry spikes).",
"  vec2 t = vec2(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0)) * vec2(float(GW_I), float(GH_I)) - 0.5;",
"  vec2 fl = floor(t);",
"  vec2 f = t - fl;",
"  ivec2 i = ivec2(fl);",
"  vec2 f2 = f * f;",
"  vec2 f3 = f2 * f;",
"  vec4 wx = 0.5 * vec4(-f.x + 2.0 * f2.x - f3.x, 2.0 - 5.0 * f2.x + 3.0 * f3.x, f.x + 4.0 * f2.x - 3.0 * f3.x, -f2.x + f3.x);",
"  vec4 wy = 0.5 * vec4(-f.y + 2.0 * f2.y - f3.y, 2.0 - 5.0 * f2.y + 3.0 * f3.y, f.y + 4.0 * f2.y - 3.0 * f3.y, -f2.y + f3.y);",
"  float acc = 0.0;",
"  for (int j = 0; j < 4; j++) {",
"    float row = 0.0;",
"    for (int k = 0; k < 4; k++) row += wx[k] * decodeTexel(i + ivec2(k - 1, j - 1));",
"    acc += wy[j] * row;",
"  }",
"  return acc;",
"}",
"vec3 slopeAt(vec2 uv){",
"  float e = 1.0 / GW;",
"  float h = samp(uv);",
"  float hx = (samp(uv + vec2(e, 0.0)) - samp(uv - vec2(e, 0.0))) / (2.0 * e);",
"  float hy = (samp(uv + vec2(0.0, e / ASP)) - samp(uv - vec2(0.0, e / ASP))) / (2.0 * e);",
"  return vec3(h, hx, hy);",
"}",
"vec3 normalOf(float hx, float hy){ return normalize(vec3(-hx * 0.7, -hy * 0.7, 1.0)); }",
"float studio(float ry, float rz, float specular){",
"  float up = sqrt(max(0.0, rz));",
"  float broad = exp(-pow((ry - 0.3) / 0.42, 2.0)) * up;",
"  float strip = exp(-pow((ry - 0.46) / 0.09, 2.0)) * up;",
"  float rim = exp(-pow((ry + 0.62) / 0.12, 2.0)) * 0.3;",
"  float dome = 0.05 + 0.08 * max(0.0, ry + 0.4);",
"  float lit = dome + 0.42 * broad + 0.5 * strip + rim;",
"  float spec = strip * strip * strip * (0.15 + 0.6 * clamp(specular, 0.0, 1.0));",
"  return min(1.0, lit + spec);",
"}",
"float stillSheen(vec2 uv){",
"  float t = (uv.x * 0.55 + (1.0 - uv.y) * 0.45 - 0.42) / 0.3;",
"  float band = exp(-t * t);",
"  vec2 d = uv - vec2(0.38, 0.3);",
"  float glow = exp(-dot(d, d) / 0.18);",
"  return 0.056 + 0.028 * band + 0.016 * glow + 0.010 * (1.0 - uv.y);",
"}",
"float lumOf(vec2 uv, float specular){",
"  vec3 s = slopeAt(uv);",
"  vec3 n = normalOf(s.y, s.z);",
"  vec3 V = normalize(vec3((uv.x - 0.5) * 0.45, (0.5 - uv.y) * 0.45, 1.0));",
"  vec3 R = 2.0 * dot(n, V) * n - V;",
"  float env = studio(R.y, R.z, specular) - studio(-V.y, V.z, specular);",
"  float body = env * (1.0 + 0.35 * clamp(s.x * 1.5, -1.0, 1.0));",
"  return min(0.93, max(0.012, stillSheen(uv) + 0.8 * body));",
"}",
"void main(){",
"  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);",
"  float L = lumOf(uv, uSpec);",
"  float fringe = clamp(uFringe, 0.0, 1.0);",
"  if (fringe <= 0.0) { o = vec4(vec3(L), 1.0); return; }",
"  vec3 s = slopeAt(uv);",
"  float mag = length(s.yz);",
"  if (mag < 1e-6) { o = vec4(vec3(L), 1.0); return; }",
"  float tilt = min(1.0, mag * 0.35);",
"  float off = 0.006 * fringe * (0.4 + 0.6 * tilt);",
"  vec2 d = vec2(s.y / mag, s.z / mag * ASP) * off;",
"  float Lr = lumOf(uv + d, uSpec);",
"  float Lb = lumOf(uv - d, uSpec);",
"  float amt = fringe * (0.35 + 0.65 * tilt);",
"  vec3 c = vec3(L + (Lr - L) * amt, L, L + (Lb - L) * amt);",
"  o = vec4(clamp(c, 0.0, 0.93), 1.0);",
"}",
""].join("\n");

/**
 * Swell mode fragment shader: samples RGBA16F float texture [h, sx, sz, J] directly with
 * hardware LINEAR filtering (core WebGL2, zero RG8 byte-carry artifacts) and shades through
 * the same perspective obsidian-mercury studio lighting and optional chromatic edge fringe.
 */
const SWELL_FRAG = "#version 300 es\nprecision highp float;\nin vec2 vUv; out vec4 o;\nuniform sampler2D uSwell; uniform float uSpec; uniform float uFringe;\nconst float ASP = " + ASPECT.toFixed(6) + ";\n" + [
"vec3 normalOf(float hx, float hy){ return normalize(vec3(-hx * 0.7, -hy * 0.7, 1.0)); }",
"float studio(float ry, float rz, float specular){",
"  float up = sqrt(max(0.0, rz));",
"  float broad = exp(-pow((ry - 0.3) / 0.42, 2.0)) * up;",
"  float strip = exp(-pow((ry - 0.46) / 0.09, 2.0)) * up;",
"  float rim = exp(-pow((ry + 0.62) / 0.12, 2.0)) * 0.3;",
"  float dome = 0.05 + 0.08 * max(0.0, ry + 0.4);",
"  float lit = dome + 0.42 * broad + 0.5 * strip + rim;",
"  float spec = strip * strip * strip * (0.15 + 0.6 * clamp(specular, 0.0, 1.0));",
"  return min(1.0, lit + spec);",
"}",
"float stillSheen(vec2 uv){",
"  float t = (uv.x * 0.55 + (1.0 - uv.y) * 0.45 - 0.42) / 0.3;",
"  float band = exp(-t * t);",
"  vec2 d = uv - vec2(0.38, 0.3);",
"  float glow = exp(-dot(d, d) / 0.18);",
"  return 0.056 + 0.028 * band + 0.016 * glow + 0.010 * (1.0 - uv.y);",
"}",
"vec4 sampleSmooth(vec2 st){",
"  float e = 1.5 / 256.0;",
"  vec4 c = texture(uSwell, st) * 0.40;",
"  c += (texture(uSwell, st + vec2(e, 0.0)) + texture(uSwell, st - vec2(e, 0.0)) + texture(uSwell, st + vec2(0.0, e)) + texture(uSwell, st - vec2(0.0, e))) * 0.15;",
"  return c;",
"}",
"float lumSwell(vec2 uv, vec2 st, float specular){",
"  vec4 s = sampleSmooth(st);",
"  vec3 n = normalOf(s.g, s.b);",
"  vec3 V = normalize(vec3((uv.x - 0.5) * 0.45, (0.5 - uv.y) * 0.45, 1.0));",
"  vec3 R = 2.0 * dot(n, V) * n - V;",
"  float env = studio(R.y, R.z, specular) - studio(-V.y, V.z, specular);",
"  float body = env * (1.0 + 0.35 * clamp(s.r * 0.65, -1.0, 1.0));",
"  return min(0.93, max(0.012, stillSheen(uv) + 0.85 * body));",
"}",
"void main(){",
"  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);",
"  vec2 st = vec2(uv.x, uv.y / ASP) * 0.48;",
"  float L = lumSwell(uv, st, uSpec);",
"  float fringe = clamp(uFringe, 0.0, 1.0);",
"  if (fringe <= 0.0) { o = vec4(vec3(L), 1.0); return; }",
"  vec4 s = sampleSmooth(st);",
"  float mag = length(s.gb);",
"  if (mag < 1e-6) { o = vec4(vec3(L), 1.0); return; }",
"  float tilt = min(1.0, mag * 0.55);",
"  float off = 0.008 * fringe * (0.4 + 0.6 * tilt);",
"  vec2 d = vec2(s.g / mag, s.b / mag * ASP) * off;",
"  float Lr = lumSwell(uv, st + d, uSpec);",
"  float Lb = lumSwell(uv, st - d, uSpec);",
"  float amt = fringe * (0.5 + 0.5 * tilt);",
"  vec3 c = vec3(L + (Lr - L) * amt + 0.035 * amt * tilt, L, L + (Lb - L) * amt + 0.045 * amt * tilt);",
"  o = vec4(clamp(c, 0.0, 0.93), 1.0);",
"}",
""].join("\n");

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader compile failed");
  return sh;
}

function link(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string) {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link failed");
  return prog;
}

export function createWebGL2(canvas: HTMLCanvasElement): Renderer | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true, alpha: false });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const g = gl;
  const prog = link(g, VERT, FRAG);
  const swellProg = link(g, VERT, SWELL_FRAG);

  const buf = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, buf);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);

  const locRipple = g.getAttribLocation(prog, "a");
  const locSwell = g.getAttribLocation(swellProg, "a");

  const tex = g.createTexture();
  g.bindTexture(g.TEXTURE_2D, tex);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);

  const swellTex = g.createTexture();
  g.bindTexture(g.TEXTURE_2D, swellTex);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.REPEAT);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.REPEAT);

  const uH = g.getUniformLocation(prog, "uH");
  const uSpec = g.getUniformLocation(prog, "uSpec");
  const uFringe = g.getUniformLocation(prog, "uFringe");

  const uSwell = g.getUniformLocation(swellProg, "uSwell");
  const uSwellSpec = g.getUniformLocation(swellProg, "uSpec");
  const uSwellFringe = g.getUniformLocation(swellProg, "uFringe");

  return {
    kind: "webgl2",
    draw(field, p) {
      g.viewport(0, 0, canvas.width, canvas.height);
      g.useProgram(prog);
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.enableVertexAttribArray(locRipple);
      g.vertexAttribPointer(locRipple, 2, g.FLOAT, false, 0, 0);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, tex);
      g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, field.w, field.h, 0, g.RGBA, g.UNSIGNED_BYTE, encodeField(field));
      g.uniform1i(uH, 0);
      g.uniform1f(uSpec, p.specular);
      g.uniform1f(uFringe, p.fringe);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
    drawSwell(packed, gw, gh, p) {
      g.viewport(0, 0, canvas.width, canvas.height);
      g.useProgram(swellProg);
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.enableVertexAttribArray(locSwell);
      g.vertexAttribPointer(locSwell, 2, g.FLOAT, false, 0, 0);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, swellTex);
      g.pixelStorei(g.UNPACK_ALIGNMENT, 4);
      // RGBA16F is core WebGL2 and guaranteed hardware-linear-filterable with zero RG8 byte-carry artifacts.
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, gw, gh, 0, g.RGBA, g.FLOAT, packed);
      g.uniform1i(uSwell, 0);
      g.uniform1f(uSwellSpec, p.specular);
      g.uniform1f(uSwellFringe, p.fringe);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
    dispose() {
      g.deleteTexture(tex);
      g.deleteTexture(swellTex);
      g.deleteProgram(prog);
      g.deleteProgram(swellProg);
      g.deleteBuffer(buf);
    },
  };
}

export function createCanvas2D(canvas: HTMLCanvasElement): Renderer | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const off = document.createElement("canvas");
  off.width = GRID_W * 3;
  off.height = GRID_H * 3;
  const octx = off.getContext("2d");
  if (!octx) return null;
  return {
    kind: "canvas2d",
    draw(field, p) {
      const img = octx.createImageData(off.width, off.height);
      img.data.set(renderRGBA(field, off.width, off.height, p));
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    },
    drawSwell(packed, gw, gh, p) {
      const img = octx.createImageData(off.width, off.height);
      img.data.set(renderSwellRGBA(packed, gw, gh, off.width, off.height, p));
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    },
    dispose() {},
  };
}

export interface EngineState {
  running: boolean;
  renderer: RendererKind;
  pulses: number;
  lastSettleMs: number | null;
  simMode: SimMode;
  swellPlaying: boolean;
  swellTimeMs: number;
  lastStepMs: number | null;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  getParams(): WaveParams;
  onState?(s: EngineState): void;
  forceCanvas2D?: boolean;
}

export interface Engine {
  pulse(nx: number, ny: number): void;
  redraw(): void;
  settle(): void;
  setVisible(v: boolean): void;
  setSimMode(mode: SimMode): void;
  setSwellRunner(runner: OceanWasmRunner | null): void;
  stepSwell(timeMs: number): number | null;
  playSwell(): void;
  pauseSwell(): void;
  state(): EngineState;
  dispose(): void;
  readonly field: WaveField;
}

function safeGL(canvas: HTMLCanvasElement): Renderer | null {
  try {
    return createWebGL2(canvas);
  } catch {
    return null;
  }
}

export function createEngine(opts: EngineOptions): Engine | null {
  const renderer = (opts.forceCanvas2D ? null : safeGL(opts.canvas)) ?? createCanvas2D(opts.canvas);
  if (!renderer) return null;
  const field = new WaveField();
  let raf = 0;
  let running = false;
  let visible = true;
  let pulses = 0;
  let last = 0;
  let acc = 0;
  let startedAt = 0;
  let lastSettleMs: number | null = null;

  let simMode: SimMode = "ripple";
  let swellRunner: OceanWasmRunner | null = null;
  let swellFrame: OceanFrame | null = null;
  let swellPlaying = false;
  let swellTimeMs = OCEAN_DEFAULT_TIME_MS;
  let swellPlayStartWall = 0;
  let swellPlayStartTime = OCEAN_DEFAULT_TIME_MS;
  let lastStepMs: number | null = null;
  const swellBuf = new Float32Array(OCEAN_GRID * OCEAN_GRID * 4);

  const state = (): EngineState => ({
    running,
    renderer: renderer.kind,
    pulses,
    lastSettleMs,
    simMode,
    swellPlaying,
    swellTimeMs,
    lastStepMs,
  });
  const emit = () => opts.onState?.(state());

  const drawRipple = () => renderer.draw(field, opts.getParams());
  const drawCurrentSwell = () => {
    if (!swellFrame) return;
    const p = opts.getParams();
    packSwellField(swellFrame, p.energy, p.damping, swellBuf);
    renderer.drawSwell(swellBuf, swellFrame.width, swellFrame.height, p);
  };
  const draw = () => {
    if (simMode === "swell") {
      if (swellFrame) drawCurrentSwell();
    } else {
      drawRipple();
    }
  };

  const stopLoop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = false;
    swellPlaying = false;
  };

  const rippleFrame = (now: number) => {
    raf = 0;
    if (!running || simMode !== "ripple") return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    const p = opts.getParams();
    while (acc >= SIM_DT && !field.atRest) {
      field.step(p.damping);
      acc -= SIM_DT;
    }
    drawRipple();
    if (field.atRest) {
      running = false;
      lastSettleMs = Math.round(now - startedAt);
      emit();
      return;
    }
    raf = requestAnimationFrame(rippleFrame);
  };

  const swellAnimFrame = (now: number) => {
    raf = 0;
    if (!running || !swellPlaying || simMode !== "swell" || !swellRunner || !visible || document.hidden) {
      stopLoop();
      emit();
      return;
    }
    const elapsed = now - swellPlayStartWall;
    if (elapsed >= OCEAN_LOOP_MS) {
      swellTimeMs = swellPlayStartTime;
      swellFrame = swellRunner.step(swellTimeMs);
      lastStepMs = swellFrame.stepMs;
      drawCurrentSwell();
      stopLoop();
      emit();
      return;
    }
    swellTimeMs = (swellPlayStartTime + elapsed) % OCEAN_LOOP_MS;
    swellFrame = swellRunner.step(swellTimeMs);
    lastStepMs = swellFrame.stepMs;
    drawCurrentSwell();
    emit();
    raf = requestAnimationFrame(swellAnimFrame);
  };

  const startRipple = () => {
    if (running || !visible || document.hidden || simMode !== "ripple") return;
    running = true;
    last = performance.now();
    acc = 0;
    raf = requestAnimationFrame(rippleFrame);
    emit();
  };

  const settle = () => {
    stopLoop();
    if (simMode === "ripple") {
      field.clear();
      drawRipple();
    }
    emit();
  };

  const pauseSwell = () => {
    if (!running && !swellPlaying) return;
    stopLoop();
    emit();
  };

  const stepSwell = (timeMs: number): number | null => {
    if (!swellRunner) return null;
    stopLoop();
    const wrapped = ((Math.round(timeMs) % OCEAN_LOOP_MS) + OCEAN_LOOP_MS) % OCEAN_LOOP_MS;
    swellTimeMs = wrapped;
    swellFrame = swellRunner.step(wrapped);
    lastStepMs = swellFrame.stepMs;
    if (simMode === "swell") drawCurrentSwell();
    emit();
    return swellFrame.stepMs;
  };

  const playSwell = () => {
    if (simMode !== "swell" || !swellRunner || !visible || document.hidden) return;
    stopLoop();
    running = true;
    swellPlaying = true;
    swellPlayStartWall = performance.now();
    swellPlayStartTime = swellTimeMs;
    raf = requestAnimationFrame(swellAnimFrame);
    emit();
  };

  drawRipple();
  emit();

  return {
    field,
    pulse(nx, ny) {
      if (simMode !== "ripple" || !visible || document.hidden) return;
      const p = opts.getParams();
      field.pulse(nx, ny, p.energy);
      pulses++;
      if (!running) startedAt = performance.now();
      drawRipple();
      startRipple();
      emit();
    },
    redraw() {
      draw();
    },
    settle,
    setVisible(v) {
      visible = v;
      if (!v) {
        if (simMode === "swell") {
          pauseSwell();
        } else if (!field.atRest) {
          settle();
        }
      }
    },
    setSimMode(mode) {
      if (simMode === mode) return;
      stopLoop();
      simMode = mode;
      if (mode === "ripple") {
        drawRipple();
      } else if (swellFrame) {
        drawCurrentSwell();
      }
      emit();
    },
    setSwellRunner(runner) {
      stopLoop();
      swellRunner = runner;
      if (!runner) {
        swellFrame = null;
        lastStepMs = null;
      }
      emit();
    },
    stepSwell,
    playSwell,
    pauseSwell,
    state,
    dispose() {
      stopLoop();
      renderer.dispose();
    },
  };
}
