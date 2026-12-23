import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  applyAgentFix,
  createInitialFixtures,
  DEFAULT_EVAL_DATE,
  formatOffset,
  hexToBytes,
  mutateArtifactByte,
  sha256Hex,
  verifyArtifact,
} from "./verify-gate.ts";

test("pure TS sha256Hex matches node:crypto on empty, short, and 5970B payloads", () => {
  const samples = [
    new Uint8Array(0),
    new TextEncoder().encode("zerolang-v0.14.0-fail-closed"),
    createInitialFixtures().fixtures[0].binary,
  ];
  for (const s of samples) {
    const expected = createHash("sha256").update(s).digest("hex");
    assert.equal(sha256Hex(s), expected);
  }
});

test("hexToBytes rejects malformed, odd-length, and empty strings fail-closed", () => {
  assert.equal(hexToBytes(""), null);
  assert.equal(hexToBytes("abc"), null);
  assert.equal(hexToBytes("zzzz"), null);
  assert.deepEqual(hexToBytes("00 61 73 6d"), new Uint8Array([0x00, 0x61, 0x73, 0x6d]));
});

test("formatOffset renders canonical 4-digit uppercase hex offsets", () => {
  assert.equal(formatOffset(0), "0x0000");
  assert.equal(formatOffset(0x004c), "0x004C");
  assert.equal(formatOffset(0x00a4), "0x00A4");
  assert.equal(formatOffset(0x0118), "0x0118");
});

test("initial 6 fixtures produce exact expected verdicts and byte offsets", () => {
  const { fixtures, exceptions } = createInitialFixtures();
  assert.equal(fixtures.length, 6);

  const byId = Object.fromEntries(
    fixtures.map((f) => [f.id, verifyArtifact(f, { exceptions })])
  );

  assert.equal(byId["ocean-wasm"].verdict, "Verified");
  assert.equal(byId["ocean-wasm"].byteLength, 5970);

  assert.equal(byId["policy-eval"].verdict, "Verified");
  assert.equal(byId["policy-eval"].byteLength, 1840);

  assert.equal(byId["shopify-price-sync"].verdict, "Refused");
  assert.equal(byId["shopify-price-sync"].firstViolationOffset, 0x00a4);
  assert.equal(
    byId["shopify-price-sync"].gates.find((g) => g.id === "memory-guard")?.status,
    "fail"
  );

  assert.equal(byId["batch-normalizer"].verdict, "Refused");
  assert.equal(byId["batch-normalizer"].firstViolationOffset, 0x004c);
  assert.equal(
    byId["batch-normalizer"].gates.find((g) => g.id === "loop-certifier")?.status,
    "fail"
  );

  assert.equal(byId["telemetry-pack"].verdict, "Refused");
  assert.equal(byId["telemetry-pack"].firstViolationOffset, 0x0060);
  assert.equal(
    byId["telemetry-pack"].gates.find((g) => g.id === "source-binary-lock")?.status,
    "fail"
  );

  assert.equal(byId["legacy-fft-kernel"].verdict, "Pinned Exception");
  assert.equal(byId["legacy-fft-kernel"].firstViolationOffset, 0x0118);
  assert.equal(
    byId["legacy-fft-kernel"].gates.find((g) => g.id === "exception-ledger")?.status,
    "pinned"
  );
});

test("Apply agent fix patches bytes, recomputes SHA-256, and flips all 3 Refused fixtures to Verified", () => {
  const { fixtures, exceptions } = createInitialFixtures();
  const refusedIds = ["shopify-price-sync", "batch-normalizer", "telemetry-pack"];

  for (const id of refusedIds) {
    const orig = fixtures.find((f) => f.id === id)!;
    const before = verifyArtifact(orig, { exceptions });
    assert.equal(before.verdict, "Refused");

    const patched = applyAgentFix(orig);
    const after = verifyArtifact(patched, { exceptions });
    assert.equal(after.verdict, "Verified", id + " should pass after agent fix");
    assert.equal(after.firstViolationOffset, null);
    assert.notEqual(
      before.binarySha256,
      after.binarySha256,
      id + " binary digest should change after byte patch"
    );
    assert.equal(after.binarySha256, after.sourceSha256);
  }
});

test("legacy-fft-kernel flips to Refused when exception pin is disabled, expired, or binary byte mutated", () => {
  const { fixtures, exceptions } = createInitialFixtures();
  const fft = fixtures.find((f) => f.id === "legacy-fft-kernel")!;

  assert.equal(verifyArtifact(fft, { exceptions }).verdict, "Pinned Exception");

  // 1. Disabled pin -> Refused
  const disabled = exceptions.map((e) => ({ ...e, enabled: false }));
  const rDisabled = verifyArtifact(fft, { exceptions: disabled });
  assert.equal(rDisabled.verdict, "Refused");
  assert.match(
    rDisabled.gates.find((g) => g.id === "exception-ledger")!.summary,
    /disabled/i
  );

  // 2. Expired pin -> Refused
  const expired = exceptions.map((e) => ({ ...e, expiresAt: "2026-12-19" }));
  const rExpired = verifyArtifact(fft, {
    exceptions: expired,
    evaluatedAt: DEFAULT_EVAL_DATE,
  });
  assert.equal(rExpired.verdict, "Refused");
  assert.match(
    rExpired.gates.find((g) => g.id === "exception-ledger")!.summary,
    /expired/i
  );

  // 3. Mutating a single byte invalidates SHA-256 digest pin -> Refused
  const mutated = mutateArtifactByte(fft, 0x0020);
  const rMutated = verifyArtifact(mutated, { exceptions });
  assert.equal(rMutated.verdict, "Refused");
  assert.match(
    rMutated.gates.find((g) => g.id === "exception-ledger")!.summary,
    /digest pin mismatch/i
  );
});

test("invalid evaluation clock fails closed on exception ledger", () => {
  const { fixtures, exceptions } = createInitialFixtures();
  const fft = fixtures.find((f) => f.id === "legacy-fft-kernel")!;
  const res = verifyArtifact(fft, { exceptions, evaluatedAt: "not-a-date" });
  assert.equal(res.verdict, "Refused");
  assert.equal(
    res.gates.find((g) => g.id === "exception-ledger")?.ruleCode,
    "LEDGER_INVALID_CLOCK"
  );
});

test("corrupt wasm32 magic header fails closed in Loop Certifier", () => {
  const { fixtures, exceptions } = createInitialFixtures();
  const ocean = fixtures[0];
  const corrupt = new Uint8Array(ocean.binary);
  corrupt[0] = 0xff;
  const res = verifyArtifact(
    { ...ocean, binary: corrupt, sourceHex: Buffer.from(corrupt).toString("hex") },
    { exceptions }
  );
  assert.equal(res.verdict, "Refused");
  assert.equal(
    res.gates.find((g) => g.id === "loop-certifier")?.ruleCode,
    "WASM_HEADER_INVALID"
  );
});

test("fail-closed on null, malformed, unknown arch, invalid hex, and throwing gate checks", () => {
  assert.equal(verifyArtifact(null).verdict, "Refused");
  assert.equal(verifyArtifact(undefined).verdict, "Refused");
  assert.equal(verifyArtifact({ id: "", binary: new Uint8Array(0) }).verdict, "Refused");

  const { fixtures, exceptions } = createInitialFixtures();
  const valid = fixtures[0];

  const badArch = { ...valid, arch: "mips64" as unknown as "wasm32" };
  assert.equal(verifyArtifact(badArch, { exceptions }).verdict, "Refused");

  const badHex = { ...valid, sourceHex: "zzzz-not-hex!" };
  const rBadHex = verifyArtifact(badHex, { exceptions });
  assert.equal(rBadHex.verdict, "Refused");
  assert.equal(rBadHex.gates[0].ruleCode, "SOURCE_HEX_MALFORMED");

  const rThrow = verifyArtifact(valid, {
    exceptions,
    onBeforeGate: (id) => {
      if (id === "loop-certifier") throw new Error("Verifier OOM");
    },
  });
  assert.equal(rThrow.verdict, "Refused");
  assert.match(rThrow.failClosedReason ?? "", /Verifier OOM/);
  assert.ok(rThrow.gates.every((g) => g.status === "fail"));
});
