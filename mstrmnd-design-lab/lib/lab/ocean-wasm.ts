/**
 * Fail-closed loader and field packer for vendored ocean.wasm (5,970 B, v128 SIMD).
 * Source: vercel-labs/zerolang v0.14.0 (examples/ocean-wasm/ocean.wasm), Apache-2.0.
 * Zero runtime dependencies; works in both browser and Node test environments.
 */
import type { WaveParams } from "@/lib/lab/wave-studio";

export const OCEAN_WASM_URL = "/lab/ocean.wasm";
export const OCEAN_WASM_BYTES = 5970;
export const OCEAN_WASM_SHA256 = "bf02317cc727f54187ed5a7d12dbf89b702c776b1e03a06856055dc29bdda48e";
export const OCEAN_GRID = 256;
export const OCEAN_LOOP_MS = 10_000;
export const OCEAN_DEFAULT_TIME_MS = 3500;

/** Linear memory offsets documented in vercel-labs/zerolang examples/ocean-wasm/README.md */
export const OCEAN_MEM_HD0 = 0x180000;
export const OCEAN_MEM_SL0 = 0x280000;
export const OCEAN_MEM_HD1 = 0x300000;
export const OCEAN_MEM_SL1 = 0x400000;

/** Minimal valid Wasm module using v128.const to probe WebAssembly SIMD support. */
const SIMD_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x16, 0x01, 0x14, 0x00,
  0xfd, 0x0c,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x0b,
]);

export function supportsWasmSimd(): boolean {
  try {
    return typeof WebAssembly === "object" && typeof WebAssembly.validate === "function" && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto SubtleCrypto is unavailable for SHA-256 verification.");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest("SHA-256", copy.buffer);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export interface OceanVerifyResult {
  ok: boolean;
  actualSha256: string;
  expectedSha256: string;
  byteLength: number;
  expectedBytes: number;
  reason?: string;
}

export async function verifyOceanBytes(
  bytes: Uint8Array,
  expectedSha256 = OCEAN_WASM_SHA256,
  expectedBytes = OCEAN_WASM_BYTES,
): Promise<OceanVerifyResult> {
  const actualSha256 = await sha256Hex(bytes);
  if (bytes.byteLength !== expectedBytes) {
    return {
      ok: false,
      actualSha256,
      expectedSha256,
      byteLength: bytes.byteLength,
      expectedBytes,
      reason: `Byte-length mismatch: got ${bytes.byteLength} B, expected ${expectedBytes} B.`,
    };
  }
  if (actualSha256 !== expectedSha256) {
    return {
      ok: false,
      actualSha256,
      expectedSha256,
      byteLength: bytes.byteLength,
      expectedBytes,
      reason: `SHA-256 mismatch: got ${actualSha256.slice(0, 12)}…, expected ${expectedSha256.slice(0, 12)}….`,
    };
  }
  return {
    ok: true,
    actualSha256,
    expectedSha256,
    byteLength: bytes.byteLength,
    expectedBytes,
  };
}

interface OceanExports {
  memory: WebAssembly.Memory;
  prepare(timeSec: number): number;
  step_frame(w: number, h: number, timeMs: number, flags: number): number;
  buffer_table_ptr(): number;
}

export interface OceanFrame {
  timeMs: number;
  stepMs: number;
  width: number;
  height: number;
  hD0: Float32Array;
  sl0: Float32Array;
  hD1: Float32Array;
  sl1: Float32Array;
}

export class OceanWasmRunner {
  readonly sha256: string;
  readonly byteLength: number;
  lastStepMs = 0;
  private readonly exp: OceanExports;
  private readonly hD0: Float32Array;
  private readonly sl0: Float32Array;
  private readonly hD1: Float32Array;
  private readonly sl1: Float32Array;

  constructor(instance: WebAssembly.Instance, sha256: string, byteLength: number) {
    const exp = instance.exports as unknown as OceanExports;
    if (!exp || !(exp.memory instanceof WebAssembly.Memory) || typeof exp.step_frame !== "function") {
      throw new Error("ocean.wasm missing required exports (memory, step_frame).");
    }
    this.exp = exp;
    this.sha256 = sha256;
    this.byteLength = byteLength;
    const n = OCEAN_GRID * OCEAN_GRID;
    this.hD0 = new Float32Array(exp.memory.buffer, OCEAN_MEM_HD0, n * 4);
    this.sl0 = new Float32Array(exp.memory.buffer, OCEAN_MEM_SL0, n * 2);
    this.hD1 = new Float32Array(exp.memory.buffer, OCEAN_MEM_HD1, n * 4);
    this.sl1 = new Float32Array(exp.memory.buffer, OCEAN_MEM_SL1, n * 2);
  }

  step(timeMs: number): OceanFrame {
    const wrapped = ((Math.round(timeMs) % OCEAN_LOOP_MS) + OCEAN_LOOP_MS) % OCEAN_LOOP_MS;
    const t0 = performance.now();
    this.exp.step_frame(OCEAN_GRID, OCEAN_GRID, wrapped, 0);
    const stepMs = performance.now() - t0;
    this.lastStepMs = stepMs;
    return {
      timeMs: wrapped,
      stepMs,
      width: OCEAN_GRID,
      height: OCEAN_GRID,
      hD0: this.hD0,
      sl0: this.sl0,
      hD1: this.hD1,
      sl1: this.sl1,
    };
  }

  /** Snapshot raw bytes of all four GPU wave cascade buffers (hD0..sl1) for wrap tests. */
  snapshotCascades(): Uint8Array {
    return new Uint8Array(this.exp.memory.buffer.slice(OCEAN_MEM_HD0, OCEAN_MEM_SL1 + OCEAN_GRID * OCEAN_GRID * 2 * 4));
  }
}

export type OceanLoadResult =
  | { ok: true; runner: OceanWasmRunner; sha256: string; byteLength: number }
  | {
      ok: false;
      code: "no-simd" | "fetch-failed" | "hash-mismatch" | "instantiate-failed";
      message: string;
      actualSha256?: string;
      expectedSha256?: string;
    };

export async function instantiateOceanWasm(
  bytes: Uint8Array,
  opts?: { expectedSha256?: string; simulateHashDrift?: boolean; checkSimd?: boolean },
): Promise<OceanLoadResult> {
  if (opts?.checkSimd !== false && !supportsWasmSimd()) {
    return {
      ok: false,
      code: "no-simd",
      message: "WebAssembly v128 SIMD is not supported in this browser; ocean.wasm refused fail-closed.",
    };
  }
  let candidate = bytes;
  if (opts?.simulateHashDrift) {
    candidate = new Uint8Array(bytes.byteLength);
    candidate.set(bytes);
    if (candidate.byteLength > 0) candidate[candidate.byteLength - 1] ^= 0x01;
  }
  try {
    const verify = await verifyOceanBytes(candidate, opts?.expectedSha256 ?? OCEAN_WASM_SHA256);
    if (!verify.ok) {
      return {
        ok: false,
        code: "hash-mismatch",
        message: `Fail-closed refusal: ${verify.reason ?? "SHA-256 verification failed"} Instantiation blocked.`,
        actualSha256: verify.actualSha256,
        expectedSha256: verify.expectedSha256,
      };
    }
    const copy = new Uint8Array(candidate.byteLength);
    copy.set(candidate);
    const mod = await WebAssembly.compile(copy.buffer);
    const instance = await WebAssembly.instantiate(mod);
    const runner = new OceanWasmRunner(instance, verify.actualSha256, verify.byteLength);
    return { ok: true, runner, sha256: verify.actualSha256, byteLength: verify.byteLength };
  } catch (err) {
    return {
      ok: false,
      code: "instantiate-failed",
      message: `Fail-closed refusal: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function loadOceanWasm(opts?: {
  url?: string;
  expectedSha256?: string;
  simulateHashDrift?: boolean;
}): Promise<OceanLoadResult> {
  const url = opts?.url ?? OCEAN_WASM_URL;
  try {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) {
      return {
        ok: false,
        code: "fetch-failed",
        message: `Fail-closed refusal: could not fetch ${url} (HTTP ${res.status}).`,
      };
    }
    const buf = await res.arrayBuffer();
    return instantiateOceanWasm(new Uint8Array(buf), {
      expectedSha256: opts?.expectedSha256,
      simulateHashDrift: opts?.simulateHashDrift,
    });
  } catch (err) {
    return {
      ok: false,
      code: "fetch-failed",
      message: `Fail-closed refusal: network error fetching ${url} (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Pure knob scaling for ocean-wasm Cascade 0 + Cascade 1 fields.
 * - energy (0..1): scales swell height and slope amplitude
 * - damping (0..1): attenuates high-frequency Cascade 1 chop into heavier mercury swell
 */
export function swellScaling(energy: number, damping: number): {
  energyScale: number;
  cascade1Mix: number;
  slopeGain: number;
} {
  const e = clamp01(energy);
  const d = clamp01(damping);
  const energyScale = 0.25 + 1.15 * e;
  const cascade1Mix = (1 - d) * 0.28;
  const slopeGain = 1.25 * energyScale;
  return { energyScale, cascade1Mix, slopeGain };
}

/**
 * Pack ocean.wasm Cascade 0 (hD0, sl0) + damped Cascade 1 (hD1, sl1) into a 256x256 RGBA Float32Array:
 * R = normalized height, G = slope X, B = slope Z, A = Jacobian/crest indicator.
 * Used for hardware float texture upload (RGBA16F) with zero RG8 byte-carry artifacts.
 */
export function packSwellField(
  frame: Pick<OceanFrame, "width" | "height" | "hD0" | "sl0" | "hD1" | "sl1">,
  energy: number,
  damping: number,
  out?: Float32Array,
): Float32Array {
  const n = frame.width * frame.height;
  const dst = out && out.length === n * 4 ? out : new Float32Array(n * 4);
  const { energyScale, cascade1Mix, slopeGain } = swellScaling(energy, damping);
  const { hD0, sl0, hD1, sl1 } = frame;
  for (let i = 0; i < n; i++) {
    const i4 = i * 4;
    const i2 = i * 2;
    const h = (hD0[i4] * 0.22 + cascade1Mix * hD1[i4] * 0.65) * energyScale;
    const sx = (sl0[i2] + cascade1Mix * sl1[i2]) * slopeGain;
    const sz = (sl0[i2 + 1] + cascade1Mix * sl1[i2 + 1]) * slopeGain;
    dst[i4] = h;
    dst[i4 + 1] = sx;
    dst[i4 + 2] = sz;
    dst[i4 + 3] = hD0[i4 + 3];
  }
  return dst;
}

/** Software fallback shading matching the WebGL2 obsidian-mercury swell shader. */
function studio(ry: number, rz: number, specular: number): number {
  const up = Math.sqrt(Math.max(0, rz));
  const broad = Math.exp(-Math.pow((ry - 0.3) / 0.42, 2)) * up;
  const strip = Math.exp(-Math.pow((ry - 0.46) / 0.09, 2)) * up;
  const rim = Math.exp(-Math.pow((ry + 0.62) / 0.12, 2)) * 0.3;
  const dome = 0.05 + 0.08 * Math.max(0, ry + 0.4);
  const lit = dome + 0.42 * broad + 0.5 * strip + rim;
  const spec = strip * strip * strip * (0.15 + 0.6 * clamp01(specular));
  return Math.min(1, lit + spec);
}

function stillSheen(u: number, v: number): number {
  const t = (u * 0.55 + (1 - v) * 0.45 - 0.42) / 0.3;
  const band = Math.exp(-t * t);
  const dx = u - 0.38;
  const dy = v - 0.3;
  const glow = Math.exp(-(dx * dx + dy * dy) / 0.18);
  return 0.056 + 0.028 * band + 0.016 * glow + 0.01 * (1 - v);
}

function samplePacked(packed: Float32Array, gw: number, gh: number, u: number, v: number): [number, number, number] {
  const fx = (((u % 1) + 1) % 1) * gw;
  const fy = (((v % 1) + 1) % 1) * gh;
  const x0 = Math.floor(fx) % gw;
  const y0 = Math.floor(fy) % gh;
  const x1 = (x0 + 1) % gw;
  const y1 = (y0 + 1) % gh;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const i00 = (y0 * gw + x0) * 4;
  const i10 = (y0 * gw + x1) * 4;
  const i01 = (y1 * gw + x0) * 4;
  const i11 = (y1 * gw + x1) * 4;
  const h = (packed[i00] * (1 - tx) + packed[i10] * tx) * (1 - ty) + (packed[i01] * (1 - tx) + packed[i11] * tx) * ty;
  const sx = (packed[i00 + 1] * (1 - tx) + packed[i10 + 1] * tx) * (1 - ty) + (packed[i01 + 1] * (1 - tx) + packed[i11 + 1] * tx) * ty;
  const sz = (packed[i00 + 2] * (1 - tx) + packed[i10 + 2] * tx) * (1 - ty) + (packed[i01 + 2] * (1 - tx) + packed[i11 + 2] * tx) * ty;
  return [h, sx, sz];
}

function lumSwellAt(packed: Float32Array, gw: number, gh: number, u: number, v: number, specular: number): number {
  const [h, sx, sz] = samplePacked(packed, gw, gh, u, v);
  const nx = -sx * 0.7;
  const ny = -sz * 0.7;
  const invN = 1 / Math.hypot(nx, ny, 1);
  const N = [nx * invN, ny * invN, invN];
  const vx = (u - 0.5) * 0.45;
  const vy = (0.5 - v) * 0.45;
  const invV = 1 / Math.hypot(vx, vy, 1);
  const V = [vx * invV, vy * invV, invV];
  const ndv = N[0] * V[0] + N[1] * V[1] + N[2] * V[2];
  const ry = 2 * ndv * N[1] - V[1];
  const rz = 2 * ndv * N[2] - V[2];
  const env = studio(ry, rz, specular) - studio(-V[1], V[2], specular);
  const body = env * (1 + 0.35 * Math.max(-1, Math.min(1, h * 0.75)));
  return Math.min(0.93, Math.max(0.012, stillSheen(u, v) + 0.8 * body));
}

export function renderSwellRGBA(
  packed: Float32Array,
  gw: number,
  gh: number,
  width: number,
  height: number,
  params: WaveParams,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const fr = clamp01(params.fringe);
  const sp = clamp01(params.specular);
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const L = lumSwellAt(packed, gw, gh, u, v, sp);
      let r = L;
      let g = L;
      let b = L;
      if (fr > 0.001) {
        const [, sx, sz] = samplePacked(packed, gw, gh, u, v);
        const slope = Math.hypot(sx, sz);
        const edge = Math.min(1, Math.max(0, (slope - 0.14) * 1.4));
        const shift = 0.006 * fr * (0.4 + 0.6 * edge);
        const Lr = lumSwellAt(packed, gw, gh, u + shift, v + shift * 0.5, sp);
        const Lb = lumSwellAt(packed, gw, gh, u - shift, v - shift * 0.5, sp);
        const k = fr * edge * 0.75;
        r = L + (Lr - L) * k + k * 0.06;
        g = L + (Lr + Lb - 2 * L) * k * 0.25;
        b = L + (Lb - L) * k + k * 0.08;
      }
      const o = (y * width + x) * 4;
      out[o] = Math.max(0, Math.min(255, Math.round(r * 255)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      out[o + 3] = 255;
    }
  }
  return out;
}
