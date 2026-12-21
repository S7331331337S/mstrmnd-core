/**
 * Sandboxed shader runtime. `buildShaderDoc` returns the `srcdoc` of an
 * `<iframe sandbox="allow-scripts">` (no same-origin: opaque origin, no
 * cookies, no storage, no parent DOM) with a strict CSP (no network, no
 * frames, no forms, scripts only the inline runtime below).
 *
 * The agent's shader text travels as JSON data (`<script type="application/json">`
 * with `<` escaped), is only ever handed to the GPU compiler, and is never
 * evaluated as JavaScript. The runtime:
 *   - picks WebGPU (WGSL) when available, else WebGL2 (GLSL)
 *   - reports compile/link errors with lines relative to the agent's code
 *   - caps DPR, canvas side and FPS; renders a still frame when told not to run
 *   - runs only when the host says so (visible, not paused, tab visible)
 *
 * Reusable: any surface can mount this doc in a sandboxed iframe (see
 * `app/_components/shader/shader-canvas.tsx`) and share the uniform contract.
 */
import {
  GLSL_VERTEX,
  SHADER_RUNTIME,
  glslPrelude,
  lineCount,
  resolveUniforms,
  wgslPrelude,
  type ShaderSpec,
} from "./spec.ts";

export const SHADER_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src 'none'",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** JSON that is safe inside an inline <script> (no `</script`, no `<!--`). */
export function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Host → iframe commands (`postMessage` with targetOrigin "*": the iframe origin is opaque). */
export type ShaderCommand =
  | { source: "mstrmnd-shader-host"; id: string; cmd: "settings"; fps: number; dpr: number }
  | { source: "mstrmnd-shader-host"; id: string; cmd: "run"; value: boolean }
  | { source: "mstrmnd-shader-host"; id: string; cmd: "params"; values: Record<string, number> };

export const SHADER_RUNTIME_SOURCE = String.raw`
(function () {
  "use strict";
  var cfg = JSON.parse(document.getElementById("cfg").textContent);
  var cv = document.getElementById("c");
  var targetFps = 60, targetDpr = 1, acc = 0;
  var frames = 0, sampleStart = 0, sizeDirty = true;
  var cssWidth = 1, cssHeight = 1;
  var running = false, raf = 0, prev = 0, t = 0, backend = "none";
  var mouse = [0.5, 0.5];
  var paramVals = {};
  for (var pi = 0; pi < cfg.params.length; pi++) paramVals[cfg.params[pi].key] = cfg.params[pi].value;
  var drawFn = null, disposed = false, failed = false;

  function post(m) {
    m.source = "mstrmnd-shader"; m.id = cfg.id;
    try { parent.postMessage(m, cfg.parentOrigin); } catch (e) {}
  }
  window.addEventListener("pagehide", function () { disposed = true; stop(); });
  function fail(kind, be, errors) {
    if (failed || disposed) return; failed = true; stop();
    post({ type: "error", kind: kind, backend: be, errors: errors });
  }
  function sizeCanvas() {
    if (!sizeDirty) return;
    sizeDirty = false;
    var dpr = Math.min(window.devicePixelRatio || 1, targetDpr, cfg.maxDpr);
    // Scale both axes together so the safety cap never stretches the image.
    var scale = Math.min(dpr, cfg.maxSide / Math.max(cssWidth, cssHeight));
    var w = Math.max(1, Math.round(cssWidth * scale));
    var h = Math.max(1, Math.round(cssHeight * scale));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  function uniformValues(time) {
    return {
      time: cfg.uniforms.time ? time : 0,
      res: cfg.uniforms.resolution ? [cv.width, cv.height] : [0, 0],
      mouse: cfg.uniforms.mouse ? mouse : [0.5, 0.5],
      params: cfg.params.map(function (p) { return paramVals[p.key]; })
    };
  }
  function renderOnce(time) {
    if (!drawFn || failed) return;
    try { sizeCanvas(); drawFn(uniformValues(time)); }
    catch (e) { fail("runtime", backend, [{ line: null, message: String((e && e.message) || e).slice(0, 600) }]); }
  }
  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    var dt = Math.min(now - prev, 100);
    prev = now; t += dt / 1000; acc += dt;
    var interval = 1000 / targetFps;
    // Preserve the remainder and tolerate sub-ms browser timestamp jitter.
    if (acc + 0.5 < interval) return;
    acc -= interval * Math.max(1, Math.floor((acc + 0.5) / interval));
    renderOnce(t);
    frames++;
    if (now - sampleStart >= 1000) {
      post({ type: "stats", backend: backend, fps: frames * 1000 / (now - sampleStart), width: cv.width, height: cv.height });
      frames = 0; sampleStart = now;
    }
  }
  function start() {
    if (running || !drawFn || failed || !cfg.uniforms.time || document.hidden) return;
    running = true; prev = performance.now(); sampleStart = prev; frames = 0; acc = 0; raf = requestAnimationFrame(loop);
  }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  var wantRun = false;
  function apply() { if (wantRun && !document.hidden) start(); else stop(); }
  document.addEventListener("visibilitychange", apply);
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || d.source !== "mstrmnd-shader-host" || d.id !== cfg.id) return;
    if (d.cmd === "settings") {
      if (d.fps === 30 || d.fps === 60 || d.fps === 120) targetFps = Math.min(d.fps, cfg.maxFps);
      if (typeof d.dpr === "number" && isFinite(d.dpr)) targetDpr = Math.min(cfg.maxDpr, Math.max(0.5, d.dpr));
      sizeDirty = true; acc = 0;
      if (!running) renderOnce(t || cfg.staticTime);
      return;
    }
    if (d.cmd === "params" && d.values && typeof d.values === "object") {
      for (var i = 0; i < cfg.params.length; i++) {
        var k = cfg.params[i].key, v = d.values[k];
        if (typeof v === "number" && isFinite(v)) paramVals[k] = Math.min(cfg.params[i].max, Math.max(cfg.params[i].min, v));
      }
      if (!running) renderOnce(t || (cfg.uniforms.time ? cfg.staticTime : 0));
      return;
    }
    if (d.cmd !== "run") return;
    wantRun = !!d.value; apply();
  });
  var resizeObs = window.ResizeObserver ? new ResizeObserver(function (entries) {
    cssWidth = entries[0].contentRect.width; cssHeight = entries[0].contentRect.height;
    sizeDirty = true;
    if (!running) renderOnce(t || cfg.staticTime);
  }) : null;
  function bindCanvas() {
    var bounds = cv.getBoundingClientRect();
    cssWidth = bounds.width; cssHeight = bounds.height; sizeDirty = true;
    cv.addEventListener("pointermove", function (e) {
      var r = cv.getBoundingClientRect();
      mouse = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
      if (!running) renderOnce(cfg.uniforms.time ? t || cfg.staticTime : 0);
    });
    if (resizeObs) resizeObs.observe(cv);
  }
  bindCanvas();
  // A canvas that has had a "webgpu" context can never give out "webgl2", so fallback swaps the element.
  function freshCanvas() {
    if (resizeObs) resizeObs.disconnect();
    var n = document.createElement("canvas"); n.id = "c";
    cv.parentNode.replaceChild(n, cv); cv = n; bindCanvas();
  }

  /* ------------------------------------------------------------ WebGPU */
  function wgslErrors(info) {
    var out = [];
    for (var i = 0; i < info.messages.length; i++) {
      var m = info.messages[i];
      if (m.type !== "error") continue;
      var line = m.lineNum - cfg.wgslPreludeLines;
      out.push({ line: line > 0 ? line : null, message: m.message });
    }
    return out;
  }
  async function initWebGpu() {
    if (!navigator.gpu) return "unsupported";
    var adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return "unsupported";
    var device = await adapter.requestDevice();
    var ctx = cv.getContext("webgpu");
    if (!ctx) return "unsupported";
    var format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device: device, format: format, alphaMode: "opaque" });
    var module = device.createShaderModule({ code: cfg.wgslPrelude + cfg.wgsl });
    var info = await module.getCompilationInfo();
    var errs = wgslErrors(info);
    if (errs.length) { fail("compile", "webgpu", errs); return "failed"; }
    var bgl = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 3, buffer: { type: "uniform" } }] });
    var pipeline;
    try {
      pipeline = await device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        vertex: { module: module, entryPoint: "vs_main" },
        fragment: { module: module, entryPoint: "fs_main", targets: [{ format: format }] },
        primitive: { topology: "triangle-list" }
      });
    } catch (e) {
      fail("compile", "webgpu", [{ line: null, message: String((e && e.message) || e).slice(0, 600) }]); return "failed";
    }
    var buf = device.createBuffer({ size: 64, usage: 0x40 | 0x8 });
    var bind = device.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: buf } }] });
    var data = new Float32Array(16);
    device.addEventListener("uncapturederror", function (ev) {
      fail("runtime", "webgpu", [{ line: null, message: String(ev.error && ev.error.message || "GPU error").slice(0, 600) }]);
    });
    device.lost.then(function (l) {
      if (disposed || failed) return;
      // Prefer carrying on with the GLSL version over showing an error.
      if (cfg.glsl) {
        stop(); drawFn = null; freshCanvas();
        if (initWebGl2() === "ok") { renderOnce(t || (cfg.uniforms.time ? cfg.staticTime : 0)); post({ type: "ready", backend: backend }); apply(); return; }
        if (failed) return;
      }
      fail("runtime", "webgpu", [{ line: null, message: "GPU device lost: " + String(l.message || l.reason).slice(0, 200) }]);
    });
    drawFn = function (u) {
      data[0] = u.time; data[2] = u.res[0]; data[3] = u.res[1]; data[4] = u.mouse[0]; data[5] = u.mouse[1];
      for (var pk = 0; pk < u.params.length; pk++) data[6 + pk] = u.params[pk];
      device.queue.writeBuffer(buf, 0, data);
      var enc = device.createCommandEncoder();
      var pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }] });
      pass.setPipeline(pipeline); pass.setBindGroup(0, bind); pass.draw(3); pass.end();
      device.queue.submit([enc.finish()]);
    };
    backend = "webgpu";
    return "ok";
  }

  /* ------------------------------------------------------------ WebGL2 */
  function glslErrors(log) {
    var out = [], re = /ERROR:\s*\d+:(\d+):\s*([^\n]*)/g, m;
    while ((m = re.exec(log))) {
      var line = parseInt(m[1], 10) - cfg.glslPreludeLines;
      out.push({ line: line > 0 ? line : null, message: m[2] });
    }
    if (!out.length && log) out.push({ line: null, message: log.trim().slice(0, 600) });
    return out;
  }
  function initWebGl2() {
    var gl = cv.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) return "unsupported";
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return { err: glslErrors(gl.getShaderInfoLog(s) || "") };
      return { s: s };
    }
    var vs = sh(gl.VERTEX_SHADER, cfg.glslVertex);
    var fs = sh(gl.FRAGMENT_SHADER, cfg.glslPrelude + cfg.glsl);
    if (fs.err || vs.err) { fail("compile", "webgl2", fs.err || vs.err); return "failed"; }
    var pg = gl.createProgram();
    gl.attachShader(pg, vs.s); gl.attachShader(pg, fs.s); gl.linkProgram(pg);
    if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) { fail("compile", "webgl2", glslErrors(gl.getProgramInfoLog(pg) || "link failed")); return "failed"; }
    gl.useProgram(pg);
    var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pg, "a_pos"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var uT = gl.getUniformLocation(pg, "u_time"), uR = gl.getUniformLocation(pg, "u_resolution"), uM = gl.getUniformLocation(pg, "u_mouse");
    var uP = cfg.params.map(function (p) { return gl.getUniformLocation(pg, "u_" + p.key); });
    drawFn = function (u) {
      gl.viewport(0, 0, cv.width, cv.height);
      if (uT) gl.uniform1f(uT, u.time); if (uR) gl.uniform2f(uR, u.res[0], u.res[1]); if (uM) gl.uniform2f(uM, u.mouse[0], u.mouse[1]);
      for (var pj = 0; pj < uP.length; pj++) if (uP[pj]) gl.uniform1f(uP[pj], u.params[pj]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    backend = "webgl2";
    return "ok";
  }

  /* -------------------------------------------------------------- boot */
  async function boot() {
    try {
      var r = "unsupported";
      if (cfg.wgsl) {
        try { r = await initWebGpu(); } catch (e) { r = "unsupported"; }
        if (r === "failed") return;
      }
      if (r !== "ok" && cfg.glsl) { freshCanvas(); r = initWebGl2(); if (r === "failed") return; }
      if (r !== "ok") {
        fail("unsupported", "none", [{ line: null, message: cfg.wgsl && !cfg.glsl
          ? "This shader is WebGPU-only and this browser has no WebGPU. Ask Maestro for a GLSL version."
          : "This browser can't run WebGL2, so the shader can't be drawn." }]);
        return;
      }
      renderOnce(cfg.uniforms.time ? cfg.staticTime : 0);
      post({ type: "ready", backend: backend });
    } catch (e) {
      fail("runtime", backend, [{ line: null, message: String((e && e.message) || e).slice(0, 600) }]);
    }
  }
  boot();
})();
`;

export interface ShaderDocInput {
  wgsl?: string;
  glsl?: string;
  uniforms?: ShaderSpec["uniforms"];
  /** Tunable floats (names, ranges, defaults); live values arrive through the `params` command. */
  params?: ShaderSpec["params"];
  /** Random per-mount id: the host ignores messages that don't carry it. */
  id: string;
  /** The host page origin, so the iframe can post to it and nobody else. */
  parentOrigin: string;
}

export function buildShaderDoc(input: ShaderDocInput): string {
  const params = (input.params ?? []).map((p) => ({ key: p.key, min: p.min, max: p.max, value: p.value }));
  const keys = params.map((p) => p.key);
  const wgslP = wgslPrelude(keys);
  const glslP = glslPrelude(keys);
  const cfg = {
    id: input.id,
    parentOrigin: input.parentOrigin,
    wgsl: input.wgsl ?? "",
    glsl: input.glsl ?? "",
    wgslPrelude: wgslP,
    glslPrelude: glslP,
    params,
    glslVertex: GLSL_VERTEX,
    wgslPreludeLines: lineCount(wgslP),
    glslPreludeLines: lineCount(glslP),
    uniforms: resolveUniforms(input.uniforms),
    maxDpr: SHADER_RUNTIME.maxDpr,
    maxFps: SHADER_RUNTIME.maxFps,
    maxSide: SHADER_RUNTIME.maxSide,
    staticTime: SHADER_RUNTIME.staticTime,
  };
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SHADER_CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#0a0a0b;overflow:hidden}canvas{display:block;width:100%;height:100%}</style></head><body><canvas id="c"></canvas><script type="application/json" id="cfg">${safeJson(cfg)}</script><script>${SHADER_RUNTIME_SOURCE}</script></body></html>`;
}
