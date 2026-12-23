/**
 * Fail-Closed Artifact Verifier — deterministic static verification engine
 * modeled on zerolang v0.14.0 (zero verify / zero audit).
 *
 * Zero external dependencies. Runs identically in browser and Node.js.
 */

export type TargetArch = "wasm32" | "arm64" | "x86-64";

export type GateId =
  | "source-binary-lock"
  | "loop-certifier"
  | "memory-guard"
  | "exception-ledger";

export type CoreGateId = Exclude<GateId, "exception-ledger">;

export type GateStatus = "pass" | "fail" | "pinned";

export type Verdict = "Verified" | "Refused" | "Pinned Exception";

export interface GateResult {
  id: GateId;
  name: string;
  status: GateStatus;
  ruleCode: string;
  summary: string;
  detail: string;
  violationOffset?: number;
  violationLength?: number;
}

export interface ExceptionEntry {
  id: string;
  artifactId: string;
  gateId: CoreGateId;
  offset: number;
  ruleCode: string;
  artifactSha256: string;
  owner: string;
  reason: string;
  expiresAt: string; // YYYY-MM-DD
  enabled: boolean;
}

export interface DisassemblyHint {
  length: number;
  mnemonic: string;
  comment: string;
}

export interface RepairPatch {
  label: string;
  description: string;
  offset: number;
  originalBytes: number[];
  patchedBytes: number[];
  syncSourceHex: boolean;
  repairedMnemonic: string;
  repairedComment: string;
}

export interface ArtifactFixture {
  id: string;
  name: string;
  arch: TargetArch;
  byteLength: number;
  description: string;
  binary: Uint8Array;
  sourceHex: string;
  loopSummary: {
    certified: number;
    total: number;
  };
  repairPatch?: RepairPatch;
  disassemblyHints: Record<number, DisassemblyHint>;
}

export interface VerificationReport {
  artifactId: string;
  artifactName: string;
  arch: TargetArch | "unknown";
  byteLength: number;
  binarySha256: string;
  sourceSha256: string;
  verdict: Verdict;
  failClosedReason?: string;
  gates: GateResult[];
  firstViolationOffset: number | null;
  matchedException: ExceptionEntry | null;
  evaluatedAt: string;
}

export interface VerifyOptions {
  exceptions?: ExceptionEntry[];
  evaluatedAt?: string;
  /** Optional test hook to simulate a throwing gate check (must fail closed). */
  onBeforeGate?: (gateId: GateId) => void;
}

export const DEFAULT_EVAL_DATE = "2026-12-20";

// ---------------------------------------------------------------------------
// Pure TypeScript FIPS 180-4 SHA-256 (synchronous, zero dependencies)
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: Uint8Array): string {
  const len = input.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;

  // Pad to 56 mod 64 bytes, then append 8-byte big-endian bit length
  const paddedLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(input);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (typeof hex !== "string") return null;
  const cleaned = hex.replace(/\s+/g, "");
  if (cleaned.length === 0 || cleaned.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) return null;
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function formatOffset(offset: number): string {
  return "0x" + offset.toString(16).toUpperCase().padStart(4, "0");
}

function isValidIsoDate(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed);
}

// ---------------------------------------------------------------------------
// Deterministic binary image builder for the 6 fixtures
// ---------------------------------------------------------------------------

function makeDeterministicBytes(
  length: number,
  seed: number,
  arch: TargetArch
): Uint8Array {
  const buf = new Uint8Array(length);
  // Deterministic PRNG (LCG) restricted to safe non-triggering opcodes
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    // Keep filler bytes in safe instruction ranges (0x10..0x3d or 0x50..0x7f)
    // so random bytes never accidentally form forbidden opcode sequences.
    const raw = (state >>> 24) & 0xff;
    buf[i] = raw < 128 ? 0x10 + (raw % 0x2c) : 0x50 + (raw % 0x2f);
  }

  // Write authentic architecture headers
  if (arch === "wasm32" && length >= 32) {
    // WebAssembly binary magic + version 1
    buf.set([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00], 0);
    // Type section (id=1), Function section (id=3), Memory section (id=5, min=1, max=16)
    buf.set(
      [
        0x01, 0x07, 0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, 0x03, 0x02, 0x01,
        0x00, 0x05, 0x04, 0x01, 0x01, 0x01, 0x10, 0x0a,
      ],
      8
    );
  } else if (arch === "arm64" && length >= 32) {
    // ELF64 AArch64 header prefix (7f 45 4c 46 02 01 01 00 ... EM_AARCH64=0xb7)
    buf.set(
      [
        0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0xb7, 0x00, 0x01, 0x00, 0x00, 0x00,
      ],
      0
    );
  } else if (arch === "x86-64" && length >= 32) {
    // ELF64 x86-64 header prefix (EM_X86_64=0x3e)
    buf.set(
      [
        0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x3e, 0x00, 0x01, 0x00, 0x00, 0x00,
      ],
      0
    );
  }

  return buf;
}

// ---------------------------------------------------------------------------
// Four Fail-Closed Verification Gates
// ---------------------------------------------------------------------------

function runSourceBinaryLock(fixture: ArtifactFixture): {
  gate: GateResult;
  binarySha256: string;
  sourceSha256: string;
} {
  const binarySha256 = sha256Hex(fixture.binary);
  const sourceBytes = hexToBytes(fixture.sourceHex);
  if (!sourceBytes) {
    return {
      binarySha256,
      sourceSha256: "INVALID_HEX",
      gate: {
        id: "source-binary-lock",
        name: "Source / Binary Lock",
        status: "fail",
        ruleCode: "SOURCE_HEX_MALFORMED",
        summary: "Malformed .hex source encoding",
        detail:
          "Failed closed: .hex source image is empty, odd-length, or contains non-hex characters.",
        violationOffset: 0,
        violationLength: 4,
      },
    };
  }

  const sourceSha256 = sha256Hex(sourceBytes);
  if (sourceSha256 !== binarySha256) {
    // Find exact first differing byte offset
    const minLen = Math.min(sourceBytes.length, fixture.binary.length);
    let diffOffset = minLen;
    for (let i = 0; i < minLen; i++) {
      if (sourceBytes[i] !== fixture.binary[i]) {
        diffOffset = i;
        break;
      }
    }
    return {
      binarySha256,
      sourceSha256,
      gate: {
        id: "source-binary-lock",
        name: "Source / Binary Lock",
        status: "fail",
        ruleCode: "SOURCE_DIGEST_DRIFT",
        summary: `.hex source drift at ${formatOffset(diffOffset)}`,
        detail: `SHA-256 mismatch between .hex source (${sourceSha256.slice(0, 12)}…) and binary image (${binarySha256.slice(0, 12)}…). First byte divergence at ${formatOffset(diffOffset)}.`,
        violationOffset: diffOffset,
        violationLength: 4,
      },
    };
  }

  return {
    binarySha256,
    sourceSha256,
    gate: {
      id: "source-binary-lock",
      name: "Source / Binary Lock",
      status: "pass",
      ruleCode: "SOURCE_LOCK_OK",
      summary: `SHA-256 locked (${binarySha256.slice(0, 12)}…)`,
      detail:
        "Recomputed SHA-256 of .hex source matches binary image byte-for-byte.",
    },
  };
}

function runLoopCertifier(fixture: ArtifactFixture): GateResult {
  const { binary, arch } = fixture;

  if (arch === "arm64") {
    // Scan 4-byte aligned AArch64 instructions for uncertified backward branch:
    // 0xfc 0xff 0xff 0x17 => b .-16 (unconditional back-edge without bound proof)
    for (let i = 32; i + 3 < binary.length; i += 4) {
      if (
        binary[i] === 0xfc &&
        binary[i + 1] === 0xff &&
        binary[i + 2] === 0xff &&
        binary[i + 3] === 0x17
      ) {
        return {
          id: "loop-certifier",
          name: "Loop Certifier",
          status: "fail",
          ruleCode: "LOOP_UNCERTIFIED_BACKEDGE",
          summary: `Uncertified back-edge at ${formatOffset(i)}`,
          detail: `AArch64 unconditional backward branch (b .-16, fc ff ff 17) at ${formatOffset(i)} lacks a decreasing induction variant or static bound certificate.`,
          violationOffset: i,
          violationLength: 4,
        };
      }
    }
  } else if (arch === "wasm32") {
    // Verify Wasm magic header first (fail closed on corrupt header)
    if (
      binary.length < 8 ||
      binary[0] !== 0x00 ||
      binary[1] !== 0x61 ||
      binary[2] !== 0x73 ||
      binary[3] !== 0x6d
    ) {
      return {
        id: "loop-certifier",
        name: "Loop Certifier",
        status: "fail",
        ruleCode: "WASM_HEADER_INVALID",
        summary: "Invalid wasm32 magic header at 0x0000",
        detail:
          "Failed closed: expected WebAssembly magic 00 61 73 6d at offset 0x0000.",
        violationOffset: 0,
        violationLength: 4,
      };
    }
    // Scan for uncertified wasm loop back-edge pattern: 03 40 0c 00 (loop void; br 0)
    for (let i = 32; i + 3 < binary.length; i++) {
      if (
        binary[i] === 0x03 &&
        binary[i + 1] === 0x40 &&
        binary[i + 2] === 0x0c &&
        binary[i + 3] === 0x00
      ) {
        return {
          id: "loop-certifier",
          name: "Loop Certifier",
          status: "fail",
          ruleCode: "LOOP_UNCERTIFIED_BACKEDGE",
          summary: `Unbounded wasm loop at ${formatOffset(i)}`,
          detail: `WebAssembly loop back-edge (03 40 0c 00) at ${formatOffset(i)} has no static trip-count proof.`,
          violationOffset: i,
          violationLength: 4,
        };
      }
    }
  } else if (arch === "x86-64") {
    // Scan for uncertified x86-64 backward jump: eb f8 (jmp short -8)
    for (let i = 32; i + 1 < binary.length; i++) {
      if (binary[i] === 0xeb && binary[i + 1] === 0xf8) {
        return {
          id: "loop-certifier",
          name: "Loop Certifier",
          status: "fail",
          ruleCode: "LOOP_UNCERTIFIED_BACKEDGE",
          summary: `Unbounded x86-64 loop at ${formatOffset(i)}`,
          detail: `x86-64 backward jump (eb f8) at ${formatOffset(i)} lacks a static loop bound certificate.`,
          violationOffset: i,
          violationLength: 2,
        };
      }
    }
  } else {
    return {
      id: "loop-certifier",
      name: "Loop Certifier",
      status: "fail",
      ruleCode: "ARCH_UNSUPPORTED",
      summary: "Unsupported target architecture",
      detail: "Failed closed: loop certifier only supports wasm32, arm64, and x86-64.",
      violationOffset: 0,
      violationLength: 4,
    };
  }

  return {
    id: "loop-certifier",
    name: "Loop Certifier",
    status: "pass",
    ruleCode: "LOOP_CERTIFIED",
    summary: `${fixture.loopSummary.total}/${fixture.loopSummary.total} loops bounded`,
    detail: `All ${fixture.loopSummary.total} loop back-edges carry verified monotonic induction bounds.`,
  };
}

function runMemoryGuard(fixture: ArtifactFixture): GateResult {
  const { binary, arch } = fixture;

  if (arch === "wasm32") {
    // Scan code section for unapproved memory.grow 0 (opcode 0x40 0x00)
    // Optionally preceded by i32.const <n> (0x41 <n>)
    for (let i = 32; i + 1 < binary.length; i++) {
      if (binary[i] === 0x40 && binary[i + 1] === 0x00) {
        const start = i >= 34 && binary[i - 2] === 0x41 ? i - 2 : i;
        const len = start < i ? 4 : 2;
        return {
          id: "memory-guard",
          name: "Memory & Growth Guard",
          status: "fail",
          ruleCode: "MEM_GROW_UNAPPROVED",
          summary: `Unapproved memory.grow at ${formatOffset(i)}`,
          detail: `Opcode 40 00 (memory.grow 0) at ${formatOffset(i)} requests dynamic linear-memory expansion outside the static page ceiling.`,
          violationOffset: i,
          violationLength: len === 4 ? 2 : 2,
        };
      }
    }
  } else if (arch === "x86-64") {
    // Scan for unverified indexed affine memory load: 4c 8b 04 ce (mov r8, [rsi + rcx*8])
    for (let i = 32; i + 3 < binary.length; i++) {
      if (
        binary[i] === 0x4c &&
        binary[i + 1] === 0x8b &&
        binary[i + 2] === 0x04 &&
        binary[i + 3] === 0xce
      ) {
        return {
          id: "memory-guard",
          name: "Memory & Growth Guard",
          status: "fail",
          ruleCode: "MEM_AFFINE_BOUND",
          summary: `Affine memory bound failure at ${formatOffset(i)}`,
          detail: `x86-64 indexed load (4c 8b 04 ce — mov r8, [rsi + rcx*8]) at ${formatOffset(i)} exceeds provable static sub-region stride.`,
          violationOffset: i,
          violationLength: 4,
        };
      }
    }
  } else if (arch === "arm64") {
    // Scan for unguarded out-of-bounds store marker: ff ff 00 f9
    for (let i = 32; i + 3 < binary.length; i += 4) {
      if (
        binary[i] === 0xff &&
        binary[i + 1] === 0xff &&
        binary[i + 2] === 0x00 &&
        binary[i + 3] === 0xf9
      ) {
        return {
          id: "memory-guard",
          name: "Memory & Growth Guard",
          status: "fail",
          ruleCode: "MEM_SUBREGION_OOB",
          summary: `Out-of-bounds store at ${formatOffset(i)}`,
          detail: `AArch64 store at ${formatOffset(i)} writes outside static sub-region bounds.`,
          violationOffset: i,
          violationLength: 4,
        };
      }
    }
  }

  return {
    id: "memory-guard",
    name: "Memory & Growth Guard",
    status: "pass",
    ruleCode: "MEM_STATIC_OK",
    summary: "Static bounds verified, 0 memory.grow",
    detail:
      "All loads and stores remain inside static sub-regions with zero dynamic memory growth.",
  };
}

function runExceptionLedger(
  fixture: ArtifactFixture,
  binarySha256: string,
  coreGates: GateResult[],
  exceptions: ExceptionEntry[],
  evaluatedAt: string
): {
  gate: GateResult;
  matchedException: ExceptionEntry | null;
  verdict: Verdict;
} {
  const failedCore = coreGates.filter((g) => g.status === "fail");
  if (failedCore.length === 0) {
    return {
      verdict: "Verified",
      matchedException: null,
      gate: {
        id: "exception-ledger",
        name: "Exception Ledger (exceptions.json)",
        status: "pass",
        ruleCode: "LEDGER_CLEAN",
        summary: "No exceptions required",
        detail: "All static gates passed without invoking exceptions.json.",
      },
    };
  }

  if (!isValidIsoDate(evaluatedAt)) {
    return {
      verdict: "Refused",
      matchedException: null,
      gate: {
        id: "exception-ledger",
        name: "Exception Ledger (exceptions.json)",
        status: "fail",
        ruleCode: "LEDGER_INVALID_CLOCK",
        summary: "Invalid evaluation date — failed closed",
        detail: "Evaluation clock is malformed; exception ledger refuses all pins.",
      },
    };
  }

  const candidateForArtifact = exceptions.filter(
    (e) => e && e.artifactId === fixture.id
  );

  // Every failed core gate must be explicitly covered by a valid, enabled, non-expired, digest-pinned exception
  let primaryMatch: ExceptionEntry | null = null;
  const rejectionReasons: string[] = [];

  for (const failed of failedCore) {
    const exactEntry = candidateForArtifact.find(
      (e) => e.gateId === failed.id && e.ruleCode === failed.ruleCode
    );
    if (!exactEntry) {
      rejectionReasons.push(`No pin for ${failed.ruleCode}`);
      continue;
    }
    if (!exactEntry.enabled) {
      rejectionReasons.push(`Pin ${exactEntry.id} is disabled`);
      continue;
    }
    if (
      !exactEntry.owner?.trim() ||
      !exactEntry.reason?.trim() ||
      !isValidIsoDate(exactEntry.expiresAt)
    ) {
      rejectionReasons.push(`Pin ${exactEntry.id} metadata is incomplete`);
      continue;
    }
    if (exactEntry.expiresAt < evaluatedAt) {
      rejectionReasons.push(
        `Pin ${exactEntry.id} expired on ${exactEntry.expiresAt} (< ${evaluatedAt})`
      );
      continue;
    }
    if (exactEntry.artifactSha256 !== binarySha256) {
      rejectionReasons.push(
        `Digest pin mismatch: ledger pins ${exactEntry.artifactSha256.slice(0, 12)}…, binary is ${binarySha256.slice(0, 12)}…`
      );
      continue;
    }
    if (exactEntry.offset !== failed.violationOffset) {
      rejectionReasons.push(
        `Offset pin mismatch: ledger pins ${formatOffset(exactEntry.offset)}, violation at ${formatOffset(failed.violationOffset ?? 0)}`
      );
      continue;
    }
    primaryMatch = exactEntry;
  }

  if (rejectionReasons.length === 0 && primaryMatch) {
    return {
      verdict: "Pinned Exception",
      matchedException: primaryMatch,
      gate: {
        id: "exception-ledger",
        name: "Exception Ledger (exceptions.json)",
        status: "pinned",
        ruleCode: "LEDGER_PIN_MATCHED",
        summary: `Pinned by ${primaryMatch.owner} until ${primaryMatch.expiresAt}`,
        detail: `Digest-pinned exception ${primaryMatch.id} matches SHA-256 ${binarySha256.slice(0, 12)}… at ${formatOffset(primaryMatch.offset)}. Reason: ${primaryMatch.reason}`,
        violationOffset: primaryMatch.offset,
        violationLength: 4,
      },
    };
  }

  return {
    verdict: "Refused",
    matchedException: null,
    gate: {
      id: "exception-ledger",
      name: "Exception Ledger (exceptions.json)",
      status: "fail",
      ruleCode: "LEDGER_REFUSED",
      summary: rejectionReasons[0] ?? "No valid exception pin",
      detail: rejectionReasons.join("; ") + ". Fail-closed: execution refused.",
      violationOffset: failedCore[0]?.violationOffset,
      violationLength: failedCore[0]?.violationLength,
    },
  };
}

// ---------------------------------------------------------------------------
// Public Fail-Closed Verification Entrypoint
// ---------------------------------------------------------------------------

function makeFailClosedReport(
  reason: string,
  partial?: Partial<ArtifactFixture>,
  evaluatedAt = DEFAULT_EVAL_DATE
): VerificationReport {
  const gates: GateResult[] = [
    {
      id: "source-binary-lock",
      name: "Source / Binary Lock",
      status: "fail",
      ruleCode: "FAIL_CLOSED",
      summary: "Refused (fail-closed)",
      detail: reason,
    },
    {
      id: "loop-certifier",
      name: "Loop Certifier",
      status: "fail",
      ruleCode: "FAIL_CLOSED",
      summary: "Refused (fail-closed)",
      detail: reason,
    },
    {
      id: "memory-guard",
      name: "Memory & Growth Guard",
      status: "fail",
      ruleCode: "FAIL_CLOSED",
      summary: "Refused (fail-closed)",
      detail: reason,
    },
    {
      id: "exception-ledger",
      name: "Exception Ledger (exceptions.json)",
      status: "fail",
      ruleCode: "FAIL_CLOSED",
      summary: "Refused (fail-closed)",
      detail: reason,
    },
  ];
  return {
    artifactId: partial?.id ?? "unknown",
    artifactName: partial?.name ?? "Unknown artifact",
    arch: partial?.arch ?? "unknown",
    byteLength: partial?.binary instanceof Uint8Array ? partial.binary.length : 0,
    binarySha256: "UNVERIFIED",
    sourceSha256: "UNVERIFIED",
    verdict: "Refused",
    failClosedReason: reason,
    gates,
    firstViolationOffset: 0,
    matchedException: null,
    evaluatedAt,
  };
}

export function verifyArtifact(
  fixture: unknown,
  options: VerifyOptions = {}
): VerificationReport {
  const evaluatedAt = options.evaluatedAt ?? DEFAULT_EVAL_DATE;

  try {
    if (!fixture || typeof fixture !== "object") {
      return makeFailClosedReport(
        "Malformed artifact input: expected fixture object.",
        undefined,
        evaluatedAt
      );
    }

    const f = fixture as ArtifactFixture;
    if (
      typeof f.id !== "string" ||
      !f.id.trim() ||
      !(f.binary instanceof Uint8Array) ||
      f.binary.length === 0
    ) {
      return makeFailClosedReport(
        "Malformed artifact input: missing id or empty binary image.",
        f,
        evaluatedAt
      );
    }

    if (f.arch !== "wasm32" && f.arch !== "arm64" && f.arch !== "x86-64") {
      return makeFailClosedReport(
        `Unsupported architecture: ${String(f.arch)}`,
        f,
        evaluatedAt
      );
    }

    options.onBeforeGate?.("source-binary-lock");
    const lockRes = runSourceBinaryLock(f);

    options.onBeforeGate?.("loop-certifier");
    const loopGate = runLoopCertifier(f);

    options.onBeforeGate?.("memory-guard");
    const memGate = runMemoryGuard(f);

    options.onBeforeGate?.("exception-ledger");
    const coreGates = [lockRes.gate, loopGate, memGate];
    const ledgerRes = runExceptionLedger(
      f,
      lockRes.binarySha256,
      coreGates,
      Array.isArray(options.exceptions) ? options.exceptions : [],
      evaluatedAt
    );

    const gates = [...coreGates, ledgerRes.gate];
    const firstViolation =
      coreGates.find((g) => g.status === "fail" && g.violationOffset !== undefined)
        ?.violationOffset ?? null;

    return {
      artifactId: f.id,
      artifactName: f.name,
      arch: f.arch,
      byteLength: f.binary.length,
      binarySha256: lockRes.binarySha256,
      sourceSha256: lockRes.sourceSha256,
      verdict: ledgerRes.verdict,
      gates,
      firstViolationOffset: firstViolation,
      matchedException: ledgerRes.matchedException,
      evaluatedAt,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unexpected verification error";
    return makeFailClosedReport(
      `Fail-closed on gate exception: ${message}`,
      typeof fixture === "object" && fixture !== null
        ? (fixture as Partial<ArtifactFixture>)
        : undefined,
      evaluatedAt
    );
  }
}

// ---------------------------------------------------------------------------
// Deterministic Agent Repair & Mutation Helpers
// ---------------------------------------------------------------------------

export function applyAgentFix(fixture: ArtifactFixture): ArtifactFixture {
  if (!fixture.repairPatch) return fixture;
  const { offset, patchedBytes, syncSourceHex, repairedMnemonic, repairedComment } =
    fixture.repairPatch;
  const nextBinary = new Uint8Array(fixture.binary);
  for (let i = 0; i < patchedBytes.length; i++) {
    if (offset + i < nextBinary.length) {
      nextBinary[offset + i] = patchedBytes[i];
    }
  }
  const nextSourceHex = syncSourceHex ? bytesToHex(nextBinary) : fixture.sourceHex;
  return {
    ...fixture,
    binary: nextBinary,
    sourceHex: nextSourceHex,
    loopSummary: {
      certified: fixture.loopSummary.total,
      total: fixture.loopSummary.total,
    },
    disassemblyHints: {
      ...fixture.disassemblyHints,
      [offset]: {
        length: patchedBytes.length,
        mnemonic: repairedMnemonic,
        comment: repairedComment,
      },
    },
  };
}

export function mutateArtifactByte(
  fixture: ArtifactFixture,
  offset = 0x0020
): ArtifactFixture {
  const nextBinary = new Uint8Array(fixture.binary);
  const clamped = Math.max(0, Math.min(nextBinary.length - 1, offset));
  nextBinary[clamped] = nextBinary[clamped] ^ 0x01;
  return {
    ...fixture,
    binary: nextBinary,
    // Keep .hex in sync so Gate 1 passes and Gate 4 specifically catches the digest-pin invalidation
    sourceHex: bytesToHex(nextBinary),
  };
}

// ---------------------------------------------------------------------------
// 6 Deterministic Example Fixtures + exceptions.json Ledger
// ---------------------------------------------------------------------------

export function createInitialFixtures(): {
  fixtures: ArtifactFixture[];
  exceptions: ExceptionEntry[];
} {
  // 1. ocean-wasm (wasm32, 5,970 B) — Verified (23/23 bounded loops)
  const oceanBytes = makeDeterministicBytes(5970, 0x0cea1220, "wasm32");
  const oceanFixture: ArtifactFixture = {
    id: "ocean-wasm",
    name: "ocean-wasm",
    arch: "wasm32",
    byteLength: 5970,
    description:
      "SIMD FFT ocean heightfield kernel (v128). Static linear memory ceiling, 23/23 bounded loops.",
    binary: oceanBytes,
    sourceHex: bytesToHex(oceanBytes),
    loopSummary: { certified: 23, total: 23 },
    disassemblyHints: {
      0x0000: {
        length: 8,
        mnemonic: "wasm.magic v1",
        comment: "WebAssembly binary header",
      },
      0x0020: {
        length: 4,
        mnemonic: "v128.load align=4",
        comment: "Cascade 0 SIMD butterfly (static bounds)",
      },
    },
  };

  // 2. policy-eval (arm64, 1,840 B) — Verified
  const policyBytes = makeDeterministicBytes(1840, 0x9011c7e1, "arm64");
  const policyFixture: ArtifactFixture = {
    id: "policy-eval",
    name: "policy-eval",
    arch: "arm64",
    byteLength: 1840,
    description:
      "AArch64 deterministic policy evaluator. All branches bounded, zero heap growth.",
    binary: policyBytes,
    sourceHex: bytesToHex(policyBytes),
    loopSummary: { certified: 6, total: 6 },
    disassemblyHints: {
      0x0000: {
        length: 4,
        mnemonic: "elf64.aarch64",
        comment: "Linux AArch64 executable header",
      },
      0x0040: {
        length: 4,
        mnemonic: "subs x9, x9, #1",
        comment: "Certified monotonic loop counter",
      },
    },
  };

  // 3. shopify-price-sync (wasm32, 2,416 B) — Refused (unapproved memory.grow at 0x00A4)
  const shopifyBytes = makeDeterministicBytes(2416, 0x54091f01, "wasm32");
  shopifyBytes.set([0x41, 0x04, 0x40, 0x00], 0x00a2); // i32.const 4; memory.grow 0 at 0x00A4
  const shopifyFixture: ArtifactFixture = {
    id: "shopify-price-sync",
    name: "shopify-price-sync",
    arch: "wasm32",
    byteLength: 2416,
    description:
      "Catalog price-tier sync worker. Attempts dynamic linear-memory growth during SKU batch.",
    binary: shopifyBytes,
    sourceHex: bytesToHex(shopifyBytes),
    loopSummary: { certified: 9, total: 9 },
    repairPatch: {
      label: "Replace memory.grow with static ring buffer",
      description:
        "Patches 40 00 (memory.grow 0) at 0x00A4 to 01 01 (nop; nop) using pre-allocated static scratch page, then re-locks .hex SHA-256.",
      offset: 0x00a4,
      originalBytes: [0x40, 0x00],
      patchedBytes: [0x01, 0x01],
      syncSourceHex: true,
      repairedMnemonic: "nop; nop (static scratch page)",
      repairedComment: "Patched by agent: dynamic memory.grow removed",
    },
    disassemblyHints: {
      0x00a2: {
        length: 2,
        mnemonic: "i32.const 4",
        comment: "Requested extra 64 KiB pages",
      },
      0x00a4: {
        length: 2,
        mnemonic: "memory.grow 0",
        comment: "VIOLATION: unapproved dynamic memory growth",
      },
    },
  };

  // 4. batch-normalizer (arm64, 3,120 B) — Refused (uncertified back-edge at 0x004C)
  const batchBytes = makeDeterministicBytes(3120, 0xba7c4099, "arm64");
  batchBytes.set([0xfc, 0xff, 0xff, 0x17], 0x004c); // b .-16 uncertified back-edge
  const batchFixture: ArtifactFixture = {
    id: "batch-normalizer",
    name: "batch-normalizer",
    arch: "arm64",
    byteLength: 3120,
    description:
      "AArch64 payload normalizer. Contains an uncertified backward branch without a trip-count bound.",
    binary: batchBytes,
    sourceHex: bytesToHex(batchBytes),
    loopSummary: { certified: 11, total: 12 },
    repairPatch: {
      label: "Insert bounded induction decrement",
      description:
        "Replaces uncertified b .-16 (fc ff ff 17) at 0x004C with bounded subs x9, x9, #1 (e9 07 00 f1) and re-locks .hex digest.",
      offset: 0x004c,
      originalBytes: [0xfc, 0xff, 0xff, 0x17],
      patchedBytes: [0xe9, 0x07, 0x00, 0xf1],
      syncSourceHex: true,
      repairedMnemonic: "subs x9, x9, #1",
      repairedComment: "Patched by agent: monotonic loop bound certified",
    },
    disassemblyHints: {
      0x004c: {
        length: 4,
        mnemonic: "b .-16",
        comment: "VIOLATION: uncertified backward branch (no bound proof)",
      },
    },
  };

  // 5. telemetry-pack (wasm32, 1,280 B) — Refused (.hex source digest drift at 0x0060)
  const telemetryBytes = makeDeterministicBytes(1280, 0x7e1e0011, "wasm32");
  const telemetrySourceBytes = new Uint8Array(telemetryBytes);
  // Introduce drift in the binary at 0x0060 while .hex source holds the canonical bytes
  const canonicalAt60 = [
    telemetrySourceBytes[0x0060],
    telemetrySourceBytes[0x0061],
    telemetrySourceBytes[0x0062],
    telemetrySourceBytes[0x0063],
  ];
  telemetryBytes.set([0xde, 0xad, 0xbe, 0xef], 0x0060);
  const telemetryFixture: ArtifactFixture = {
    id: "telemetry-pack",
    name: "telemetry-pack",
    arch: "wasm32",
    byteLength: 1280,
    description:
      "Compact telemetry encoder. Binary bytes at 0x0060 drifted from the signed .hex source manifest.",
    binary: telemetryBytes,
    sourceHex: bytesToHex(telemetrySourceBytes),
    loopSummary: { certified: 4, total: 4 },
    repairPatch: {
      label: "Reconcile binary to canonical .hex source",
      description:
        "Restores drifted bytes at 0x0060 back to the verified .hex source image and re-computes SHA-256 lock.",
      offset: 0x0060,
      originalBytes: [0xde, 0xad, 0xbe, 0xef],
      patchedBytes: canonicalAt60,
      syncSourceHex: false, // binary now matches existing sourceHex!
      repairedMnemonic: "i32.const (canonical .hex)",
      repairedComment: "Patched by agent: binary matches .hex SHA-256",
    },
    disassemblyHints: {
      0x0060: {
        length: 4,
        mnemonic: "db 0xde, 0xad, 0xbe, 0xef",
        comment: "VIOLATION: binary bytes diverge from .hex source digest",
      },
    },
  };

  // 6. legacy-fft-kernel (x86-64, 4,096 B) — Pinned Exception (affine bound at 0x0118)
  const fftBytes = makeDeterministicBytes(4096, 0xff704096, "x86-64");
  fftBytes.set([0x4c, 0x8b, 0x04, 0xce], 0x0118); // mov r8, [rsi + rcx*8]
  const fftSha = sha256Hex(fftBytes);
  const fftFixture: ArtifactFixture = {
    id: "legacy-fft-kernel",
    name: "legacy-fft-kernel",
    arch: "x86-64",
    byteLength: 4096,
    description:
      "Legacy x86-64 radix-2 FFT kernel. Fails affine bound check at 0x0118; temporarily pinned in exceptions.json by SHA-256 digest.",
    binary: fftBytes,
    sourceHex: bytesToHex(fftBytes),
    loopSummary: { certified: 14, total: 14 },
    disassemblyHints: {
      0x0020: {
        length: 4,
        mnemonic: "mov rax, rdi",
        comment: "Covered by SHA-256 digest pin (mutating invalidates pin)",
      },
      0x0118: {
        length: 4,
        mnemonic: "mov r8, [rsi + rcx*8]",
        comment: "PINNED EXCEPTION: affine stride bound waived until 2027-01-15",
      },
    },
  };

  const exceptions: ExceptionEntry[] = [
    {
      id: "EXC-2026-014",
      artifactId: "legacy-fft-kernel",
      gateId: "memory-guard",
      offset: 0x0118,
      ruleCode: "MEM_AFFINE_BOUND",
      artifactSha256: fftSha,
      owner: "steele@mstrmnd.ai",
      reason:
        "Legacy radix-2 FFT butterfly stride pending bounds-checked rewrite (MSTRMND-418).",
      expiresAt: "2027-01-15",
      enabled: true,
    },
  ];

  return {
    fixtures: [
      oceanFixture,
      policyFixture,
      shopifyFixture,
      batchFixture,
      telemetryFixture,
      fftFixture,
    ],
    exceptions,
  };
}
