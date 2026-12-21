import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { buildShaderDoc, SHADER_RUNTIME_SOURCE } from "./shader/doc.ts";
import { parseShaderMessage } from "./shader/spec.ts";

async function harness() {
  const html = buildShaderDoc({ id: "test", parentOrigin: "https://example.com", glsl: "void main() {}" });
  const cfg = html.match(/id="cfg">(.*?)<\/script>/s)![1];
  let draws = 0, programs = 0, now = 0;
  const events: Record<string, (e: any) => void> = {};
  const documentEvents: Record<string, () => void> = {};
  const messages: any[] = [];
  const pending = new Map<number, (n: number) => void>();
  let id = 0;
  let observer: any;
  const gl = new Proxy({}, { get: (_, key) => {
    if (key === "drawArrays") return () => draws++;
    if (key === "createProgram") return () => { programs++; return {}; };
    if (key === "getShaderParameter" || key === "getProgramParameter") return () => true;
    if (key === "getAttribLocation") return () => 0;
    return () => ({});
  } });
  const cv = { parentNode: { replaceChild() {} }, width: 0, height: 0, getBoundingClientRect: () => ({ width: 3000, height: 1000 }), addEventListener() {}, getContext: () => gl };
  class RO {
    cb: (entries: any[]) => void;
    constructor(cb: (entries: any[]) => void) { this.cb = cb; observer = this; }
    observe() {} disconnect() {}
  }
  const doc = { createElement: () => cv, hidden: false, getElementById: (key: string) => key === "cfg" ? { textContent: cfg } : cv, addEventListener: (k: string, f: () => void) => { documentEvents[k] = f; } };
  runInNewContext(SHADER_RUNTIME_SOURCE, {
    document: doc,
    window: { devicePixelRatio: 2, ResizeObserver: RO, addEventListener: (k: string, f: any) => { events[k] = f; } },
    ResizeObserver: RO, navigator: {}, parent: { postMessage: (m: any) => messages.push(m) }, performance: { now: () => now },
    requestAnimationFrame: (cb: (n: number) => void) => { pending.set(++id, cb); return id; }, cancelAnimationFrame: (n: number) => pending.delete(n),
  });
  await new Promise(setImmediate);
  assert.ok(messages.some((m) => m.type === "ready"), JSON.stringify(messages));
  const command = (cmd: string, fields = {}) => events.message({ data: { source: "mstrmnd-shader-host", id: "test", cmd, ...fields } });
  return {
    get draws() { return draws; }, get programs() { return programs; }, cv, messages, command,
    step(ms: number) { now = ms; const callbacks = [...pending.values()]; pending.clear(); callbacks.forEach((f) => f(now)); },
    resize(w: number, h: number) { observer.cb([{ contentRect: { width: w, height: h } }]); },
    hide(value: boolean) { doc.hidden = value; documentEvents.visibilitychange(); },
  };
}

for (const hz of [60, 120, 125, 144]) for (const fps of [30, 60, 120]) {
  test(`preserves cadence: ${fps} fps target on ${hz} Hz callbacks`, async () => {
    const h = await harness();
    h.command("settings", { fps, dpr: 1 });
    const before = h.draws;
    h.command("run", { value: true });
    for (let i = 1; i <= hz * 10; i++) h.step(i * 1000 / hz);
    assert.ok(Math.abs((h.draws - before) / 10 - Math.min(hz, fps)) < 0.2);
    assert.ok(h.messages.some((m) => m.type === "stats" && m.fps > 0));
  });
}

test("live settings and uniforms keep one program; pause, resize and visibility work", async () => {
  const h = await harness();
  h.command("run", { value: true }); h.step(20);
  h.command("settings", { fps: 120, dpr: 0.5 }); h.step(40);
  h.command("params", { values: { speed: 2 } });
  assert.equal(h.programs, 1);
  assert.equal(h.cv.width, 1500); assert.equal(h.cv.height, 500);
  h.hide(true); const before = h.draws; h.step(500);
  assert.equal(h.draws, before);
  h.hide(false); h.step(520); assert.ok(h.draws > before);
  h.command("run", { value: false }); const stopped = h.draws; h.step(600);
  assert.equal(h.draws, stopped);
  h.resize(500, 250); assert.equal(h.cv.width, 250); assert.equal(h.cv.height, 125);
});

test("size safety cap preserves aspect ratio and rejects invalid metrics", async () => {
  const h = await harness();
  assert.equal(h.cv.width, 2048); assert.equal(h.cv.height, 683);
  const base = { source: "mstrmnd-shader", id: "test", type: "stats", backend: "webgl2", fps: 119.8, width: 1000, height: 500 };
  assert.equal(parseShaderMessage(base, "test")?.type, "stats");
  for (const change of [{ fps: NaN }, { fps: -1 }, { width: 9000 }, { backend: "fake" }, { id: "wrong" }]) {
    assert.equal(parseShaderMessage({ ...base, ...change }, "test"), null);
  }
});
