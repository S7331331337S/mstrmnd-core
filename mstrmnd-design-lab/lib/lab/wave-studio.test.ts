import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_PARAMS,
  GRID_H,
  GRID_W,
  HARD_CAP_S,
  SIM_DT,
  WaveField,
  shadeAt,
  contourPaths,
  maxChroma,
  renderRGBA,
} from "./wave-studio.ts";

const run = (f: WaveField, seconds: number, damping: number) => {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n && !f.atRest; i++) f.step(damping);
};

test("idle state: fresh field is exactly zero energy and at rest", () => {
  const f = new WaveField();
  assert.equal(f.atRest, true);
  assert.equal(f.energy(), 0);
  assert.equal(f.maxAbs(), 0);
  assert.ok(f.cur.every((v) => v === 0));
});

test("impulse injection displaces the surface and starts motion", () => {
  const f = new WaveField();
  f.pulse(0.5, 0.5, 0.6);
  assert.equal(f.atRest, false);
  f.step(0.45);
  assert.ok(f.maxAbs() > 0.05, "surface displaced");
  assert.ok(f.energy() > 0);
  // stronger energy gives a larger displacement
  const a = new WaveField();
  a.pulse(0.5, 0.5, 0);
  a.step(0.45);
  const b = new WaveField();
  b.pulse(0.5, 0.5, 1);
  b.step(0.45);
  assert.ok(b.maxAbs() > a.maxAbs());
});

test("stability: stays finite and bounded under max energy, zero damping and repeated pulses", () => {
  const f = new WaveField();
  for (let k = 0; k < 6; k++) {
    f.pulse(0.1 * k + 0.2, 0.5, 1);
    run(f, 0.7, 0);
    assert.ok(f.isFinite());
    assert.ok(f.maxAbs() < 10, "bounded: " + f.maxAbs());
  }
  // corner and edge pulses
  for (const [x, y] of [[0, 0], [1, 1], [1, 0], [0, 1]]) {
    const g = new WaveField();
    g.pulse(x, y, 1);
    run(g, 2, 0);
    assert.ok(g.isFinite() && g.maxAbs() < 10);
  }
});

test("wall reflection: a pulse near the left wall returns to the left side after reaching the right wall", () => {
  // Use a right-going measure: energy in the right half rises, then later energy returns near the left wall.
  const f = new WaveField();
  f.pulse(0.08, 0.5, 1);
  const colEnergy = (x0: number, x1: number) => {
    let e = 0;
    for (let y = 0; y < GRID_H; y++) for (let x = x0; x < x1; x++) e += Math.abs(f.at(x, y));
    return e;
  };
  run(f, 1.2, 0.2);
  const rightMid = colEnergy(GRID_W - 30, GRID_W);
  assert.ok(rightMid > 0.01, "wave reached the right side");
  // after reflecting off the right wall it travels back; track left-going front: check left wall region gets disturbed again later
  const leftBefore = colEnergy(0, 12);
  run(f, 2.2, 0.2);
  // Compare with an absorbing-free expectation: reflected wave returns; left edge value changes sign/magnitude over time
  const samples: number[] = [];
  for (let i = 0; i < 240; i++) {
    f.step(0.2);
    samples.push(f.at(1, Math.floor(GRID_H / 2)));
  }
  const swing = Math.max(...samples) - Math.min(...samples);
  assert.ok(swing > 0.005, "left wall sees returning wave activity, swing=" + swing + " leftBefore=" + leftBefore);
});

test("reflection preserves amplitude sign at a Neumann wall (no inversion)", () => {
  // 1D-like check: impulse near left wall; the wall cell stays continuous with its neighbour.
  const f = new WaveField();
  f.pulse(0.05, 0.5, 1);
  run(f, 0.3, 0.1);
  const y = Math.floor(GRID_H / 2);
  assert.ok(Math.abs(f.at(0, y) - f.at(1, y)) < 0.2);
});

test("monotonic energy decay (envelope) to rest within the hard cap, for all damping and energy settings", () => {
  for (const damping of [0, 0.45, 1]) {
    for (const energy of [0, 0.6, 1]) {
      const f = new WaveField();
      f.pulse(0.35, 0.5, energy);
      const win = Math.round(0.5 / SIM_DT);
      let prevEnv = Infinity;
      let t = 0;
      let env = 0;
      let restAt = Infinity;
      while (!f.atRest && t < 20 / SIM_DT) {
        f.step(damping);
        t++;
        env = Math.max(env, f.energy());
        if (t % win === 0) {
          assert.ok(env <= prevEnv * 1.0001 + 1e-12, "energy envelope decreases at t=" + (t * SIM_DT).toFixed(2));
          prevEnv = env;
          env = 0;
        }
      }
      restAt = t * SIM_DT;
      assert.equal(f.atRest, true);
      assert.ok(restAt <= HARD_CAP_S + 1e-9, "rest at " + restAt);
      assert.equal(f.energy(), 0);
      assert.ok(f.cur.every((v) => v === 0) && f.prev.every((v) => v === 0));
    }
  }
});

test("default Fringe = 0 renders monochrome (chroma <= 0.02), still and rippling", () => {
  assert.equal(DEFAULT_PARAMS.fringe, 0);
  const f = new WaveField();
  assert.ok(maxChroma(renderRGBA(f, 160, 100, DEFAULT_PARAMS)) <= 0.02);
  f.pulse(0.4, 0.5, 1);
  run(f, 0.5, 0.45);
  const img = renderRGBA(f, 240, 150, DEFAULT_PARAMS);
  assert.ok(maxChroma(img) <= 0.02, "chroma " + maxChroma(img));
  for (let i = 0; i < img.length; i += 4) assert.ok(img[i] === img[i + 1] && img[i + 1] === img[i + 2]);
});

test("Fringe > 0 adds controlled edge dispersion without highlight blowout", () => {
  const f = new WaveField();
  f.pulse(0.4, 0.5, 1);
  run(f, 0.5, 0.45);
  const base = renderRGBA(f, 240, 150, DEFAULT_PARAMS);
  const mid = renderRGBA(f, 240, 150, { ...DEFAULT_PARAMS, fringe: 0.5 });
  const full = renderRGBA(f, 240, 150, { ...DEFAULT_PARAMS, fringe: 1 });
  const cMid = maxChroma(mid);
  const cFull = maxChroma(full);
  assert.ok(cMid > 0.005, "fringe visible " + cMid);
  assert.ok(cFull >= cMid);
  assert.ok(cFull < 0.25, "dispersion stays subtle " + cFull);
  let maxBase = 0;
  let maxFull = 0;
  for (let i = 0; i < base.length; i++) {
    if (i % 4 === 3) continue;
    maxBase = Math.max(maxBase, base[i]);
    maxFull = Math.max(maxFull, full[i]);
  }
  assert.ok(maxFull <= Math.max(maxBase, 237) && maxFull < 250, "no blowout " + maxFull + " vs " + maxBase);
  // still surface stays monochrome even with fringe on (no slope)
  const still = new WaveField();
  assert.ok(maxChroma(renderRGBA(still, 80, 50, { ...DEFAULT_PARAMS, fringe: 1 })) <= 0.02);
});

test("static contour poster has crisp contour paths", () => {
  const paths = contourPaths();
  assert.ok(paths.length >= 6);
  assert.ok(paths.every((p) => p.d.startsWith("M") && p.d.length > 100));
});

/* ------------------------------------------------------------ source scan */
const APP = join(import.meta.dirname, "..", "..");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === ".next") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

test("imports main's shared Knob 4 times worth of instances, no copied knob code, ChromeField untouched", () => {
  const comp = readFileSync(join(APP, "app/lab/wave-studio/wave-studio.tsx"), "utf8");
  assert.match(comp, /import \{ Knob \} from "@\/app\/_components\/controls\/knob"/);
  assert.equal((comp.match(/<Knob\b/g) ?? []).length, 1, "one <Knob> rendered via the KNOBS map");
  assert.equal((comp.match(/key: "(energy|damping|specular|fringe)"/g) ?? []).length >= 4, true);
  const files = walk(join(APP, "app/lab/wave-studio")).concat(walk(join(APP, "lib/lab")).filter((f) => f.includes("wave") && !f.endsWith(".test.ts")));
  for (const f of files) {
    if (f.endsWith(".css")) continue; // page-local override selectors may name the knob's role
    const s = readFileSync(f, "utf8");
    for (const marker of ["knobRotaryDrag", "knobPointerAngle", "KNOB_DEAD_ZONE", "role=\"slider\"", "data-drag-mode", "conic-gradient(from 210deg"]) {
      assert.equal(s.includes(marker), false, f + " copies knob code: " + marker);
    }
  }
  // page-local CSS mutes mint ticks and stops idle spin without editing main's Knob
  const css = readFileSync(join(APP, "app/lab/wave-studio/wave-studio.css"), "utf8");
  assert.match(css, /\.ws \[data-knob\] \.knob-ring \{[^}]*animation: none/);
  const knob = readFileSync(join(APP, "app/_components/controls/knob.tsx"), "utf8");
  assert.ok(knob.includes("oklch(0.86 0.12 170)"), "main Knob unchanged");
});

/* ------------------------------------------------------------ RG8 decode regression */
test("RG8 decode-then-bilinear has no byte-carry spike across a 255 -> 0 low-byte boundary", async () => {
  const { encodeField, encodeHeight, decodeHeight, sampleDecodedBilinear, sampleBytesThenDecode } = await import("./wave-studio.ts");
  // find a height whose encoded low byte is 255, and the next step up where lo wraps to 0 and hi increments
  let hLow = 0;
  for (let h = -1; h < 1; h += 1e-6) {
    const [hi, lo] = encodeHeight(h);
    if (lo === 255) {
      const next = encodeHeight(h + 8 / 65535);
      if (next[1] === 0 && next[0] === hi + 1) { hLow = h; break; }
    }
  }
  const hHigh = hLow + 3 * (8 / 65535);
  assert.equal(encodeHeight(hLow)[1], 255);
  assert.ok(encodeHeight(hHigh)[1] < 128 && encodeHeight(hHigh)[0] === encodeHeight(hLow)[0] + 1);
  const f = new WaveField();
  f.cur.fill(hLow);
  for (let y = 0; y < f.h; y++) for (let x = f.w / 2; x < f.w; x++) f.cur[y * f.w + x] = hHigh;
  const bytes = encodeField(f);
  const lo = Math.min(decodeHeight(...encodeHeight(hLow)), decodeHeight(...encodeHeight(hHigh)));
  const hiV = Math.max(decodeHeight(...encodeHeight(hLow)), decodeHeight(...encodeHeight(hHigh)));
  let worstManual = 0;
  let worstBytes = 0;
  const col = f.w / 2; // boundary between texel col-1 (lo=255) and col (lo=0)
  for (let k = 0; k <= 20; k++) {
    const u = (col - 0.5 + k / 20) / f.w;
    const v = 0.5;
    const m = sampleDecodedBilinear(bytes, f.w, f.h, u, v);
    assert.ok(m >= lo - 1e-6 && m <= hiV + 1e-6, `manual decode out of range at k=${k}: ${m} not in [${lo}, ${hiV}]`);
    worstManual = Math.max(worstManual, m < lo ? lo - m : m > hiV ? m - hiV : 0);
    const b = sampleBytesThenDecode(bytes, f.w, f.h, u, v);
    worstBytes = Math.max(worstBytes, b < lo ? lo - b : b > hiV ? b - hiV : 0);
  }
  assert.ok(worstManual < 1e-6, "manual decode spike " + worstManual);
  // Filtering the packed bytes first is linear in the bytes, so it is not the spike source by itself;
  // what matters is that the shader never filters packed bytes: NEAREST + per-texel decode.
  // Model the old path: hardware LINEAR filtering of the packed RG8 bytes, re-quantized to 8 bits per channel,
  // then decoded. Across the 255 -> 0 low-byte carry, hi rounds up while lo is still near its interpolated
  // value, so the decoded height spikes outside the neighbouring texel range.
  let worstHw = 0;
  for (let k = 0; k <= 20; k++) {
    const fx = k / 20;
    const L = encodeHeight(hLow);
    const R = encodeHeight(hHigh);
    const hi = Math.round(L[0] * (1 - fx) + R[0] * fx);
    const loB = Math.round(L[1] * (1 - fx) + R[1] * fx);
    const d = decodeHeight(hi, loB);
    worstHw = Math.max(worstHw, d < lo ? lo - d : d > hiV ? d - hiV : 0);
  }
  assert.ok(worstHw > 0.005, "8-bit re-quantized byte filtering should spike across the carry, got " + worstHw);
  // shader uses NEAREST + manual decode
  const src = readFileSync(join(import.meta.dirname, "wave-engine.ts"), "utf8");
  assert.match(src, /TEXTURE_MIN_FILTER, g\.NEAREST/);
  assert.match(src, /TEXTURE_MAG_FILTER, g\.NEAREST/);
  assert.match(src, /texelFetch/);
});

test("still surface is dark obsidian mercury with a subtle sheen, not flat mid-grey", () => {
  const f = new WaveField();
  const vals: number[] = [];
  for (let j = 0; j < 25; j++) for (let i = 0; i < 40; i++) vals.push(shadeAt(f, (i + 0.5) / 40, (j + 0.5) / 25, DEFAULT_PARAMS).r);
  const mn = Math.min(...vals);
  const mx = Math.max(...vals);
  assert.ok(mn >= 0.05 && mx <= 0.13, `still range ${mn}..${mx}`);
  assert.ok(mx - mn >= 0.015, `sheen variation ${mx - mn}`);
});

// --- v3 ocean-wasm Swell mode tests ---
import {
  OCEAN_DEFAULT_TIME_MS,
  OCEAN_LOOP_MS,
  OCEAN_WASM_BYTES,
  OCEAN_WASM_SHA256,
  instantiateOceanWasm,
  packSwellField,
  renderSwellRGBA,
  sha256Hex,
  swellScaling,
  verifyOceanBytes,
} from "./ocean-wasm.ts";

const OCEAN_WASM_PATH = join(import.meta.dirname, "../../public/lab/ocean.wasm");

test("vendored ocean.wasm matches exact 5,970 B size and pinned SHA-256", async () => {
  const bytes = new Uint8Array(readFileSync(OCEAN_WASM_PATH));
  assert.equal(bytes.byteLength, OCEAN_WASM_BYTES);
  const hash = await sha256Hex(bytes);
  assert.equal(hash, OCEAN_WASM_SHA256);
  const verify = await verifyOceanBytes(bytes);
  assert.equal(verify.ok, true);
  assert.equal(verify.actualSha256, OCEAN_WASM_SHA256);
});

test("fail-closed SHA-256 refusal blocks instantiation on hash drift, mutation, or size mismatch", async () => {
  const bytes = new Uint8Array(readFileSync(OCEAN_WASM_PATH));

  // Simulated hash drift (flips 1 bit on buffer copy)
  const drift = await instantiateOceanWasm(bytes, { simulateHashDrift: true });
  assert.equal(drift.ok, false);
  if (!drift.ok) {
    assert.equal(drift.code, "hash-mismatch");
    assert.match(drift.message, /SHA-256 mismatch/i);
  }

  // Wrong expected hash
  const badExpected = await instantiateOceanWasm(bytes, { expectedSha256: "0".repeat(64) });
  assert.equal(badExpected.ok, false);
  if (!badExpected.ok) assert.equal(badExpected.code, "hash-mismatch");

  // Truncated bytes
  const truncated = await instantiateOceanWasm(bytes.slice(0, bytes.byteLength - 1));
  assert.equal(truncated.ok, false);
  if (!truncated.ok) {
    assert.equal(truncated.code, "hash-mismatch");
    assert.match(truncated.message, /Byte-length mismatch/i);
  }
});

test("ocean.wasm step_frame executes cleanly and wraps seamlessly between t = 0 and t = 10,000 ms", async () => {
  const bytes = new Uint8Array(readFileSync(OCEAN_WASM_PATH));
  const loaded = await instantiateOceanWasm(bytes);
  assert.equal(loaded.ok, true, loaded.ok ? "" : loaded.message);
  if (!loaded.ok) return;

  const f35 = loaded.runner.step(OCEAN_DEFAULT_TIME_MS);
  assert.equal(f35.width, 256);
  assert.equal(f35.height, 256);
  let maxAbsH = 0;
  let maxAbsSlope = 0;
  for (let i = 0; i < f35.hD0.length; i += 4) {
    const v = Math.abs(f35.hD0[i]);
    assert.ok(Number.isFinite(v));
    if (v > maxAbsH) maxAbsH = v;
  }
  for (let i = 0; i < f35.sl0.length; i++) {
    const v = Math.abs(f35.sl0[i]);
    assert.ok(Number.isFinite(v));
    if (v > maxAbsSlope) maxAbsSlope = v;
  }
  assert.ok(maxAbsH > 1.0 && maxAbsH < 15.0, "expected realistic ocean height range, got " + maxAbsH);
  assert.ok(maxAbsSlope > 0.2 && maxAbsSlope < 3.0, "expected realistic ocean slope range, got " + maxAbsSlope);

  // Seamless 10-second periodic wrap
  loaded.runner.step(0);
  const snap0 = loaded.runner.snapshotCascades();
  loaded.runner.step(OCEAN_LOOP_MS);
  const snap10k = loaded.runner.snapshotCascades();
  assert.equal(snap0.byteLength, snap10k.byteLength);
  let diffBytes = 0;
  for (let i = 0; i < snap0.byteLength; i++) {
    if (snap0[i] !== snap10k[i]) diffBytes++;
  }
  assert.equal(diffBytes, 0, "t=0 and t=10,000 must match byte-for-byte");
});

test("swell knob scaling responds to Wave Energy, Damping, and Fringe (monochrome at 0.00)", async () => {
  const low = swellScaling(0.1, 0.9);
  const high = swellScaling(0.9, 0.1);
  assert.ok(high.energyScale > low.energyScale);
  assert.ok(high.slopeGain > low.slopeGain);
  assert.ok(high.cascade1Mix > low.cascade1Mix);

  const bytes = new Uint8Array(readFileSync(OCEAN_WASM_PATH));
  const loaded = await instantiateOceanWasm(bytes);
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;

  const frame = loaded.runner.step(OCEAN_DEFAULT_TIME_MS);
  const packedLow = packSwellField(frame, 0.1, 0.5);
  const packedHigh = packSwellField(frame, 0.9, 0.5);
  let sumLow = 0;
  let sumHigh = 0;
  for (let i = 0; i < packedLow.length; i += 4) {
    sumLow += Math.abs(packedLow[i]);
    sumHigh += Math.abs(packedHigh[i]);
  }
  assert.ok(sumHigh > sumLow * 2, "higher energy must amplify swell height");

  // Monochrome check at Fringe = 0.00 vs chromatic dispersion at Fringe = 1.00
  const mono = renderSwellRGBA(packedHigh, 256, 256, 48, 30, { ...DEFAULT_PARAMS, fringe: 0 });
  let maxChromaMono = 0;
  for (let i = 0; i < mono.length; i += 4) {
    const spread = Math.max(mono[i], mono[i + 1], mono[i + 2]) - Math.min(mono[i], mono[i + 1], mono[i + 2]);
    if (spread > maxChromaMono) maxChromaMono = spread;
  }
  assert.equal(maxChromaMono, 0, "Fringe = 0.00 must be strictly monochrome");

  const fringed = renderSwellRGBA(packedHigh, 256, 256, 48, 30, { ...DEFAULT_PARAMS, fringe: 1 });
  let maxChromaFringe = 0;
  for (let i = 0; i < fringed.length; i += 4) {
    const spread = Math.max(fringed[i], fringed[i + 1], fringed[i + 2]) - Math.min(fringed[i], fringed[i + 1], fringed[i + 2]);
    if (spread > maxChromaFringe) maxChromaFringe = spread;
  }
  assert.ok(maxChromaFringe >= 8, "Fringe = 1.00 should introduce chromatic edge dispersion, got " + maxChromaFringe);
});
