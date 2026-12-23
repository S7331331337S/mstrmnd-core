import test from "node:test";
import assert from "node:assert/strict";
import {
  OPENTYPE_MAX_CHARS,
  OPENTYPE_MAX_LINE_LENGTH,
  OPENTYPE_MAX_ROWS,
  MONO_HIGHLIGHT_PRESETS,
  checkOpenTypeLimits,
  createLimitFallbackFixture,
} from "./highlight-guard.ts";

test("empty input passes with zero counts", () => {
  const report = checkOpenTypeLimits("");
  assert.equal(report.ok, true);
  assert.equal(report.chars, 0);
  assert.equal(report.rows, 0);
  assert.equal(report.maxLineLength, 0);
  assert.equal(report.violations.length, 0);
  assert.equal(report.reason, null);
});

test("exact char boundary: 8192 passes, 8193 fails", () => {
  // 41 lines of 199 chars + newline = 41 * 200 = 8200; build exact 8192 chars cleanly
  const line = "a".repeat(100);
  const eightyLines = Array.from({ length: 80 }, () => line).join("\n"); // 8000 + 79 = 8079
  const exact8192 = eightyLines + "\n" + "b".repeat(OPENTYPE_MAX_CHARS - eightyLines.length - 1);
  assert.equal(exact8192.length, 8192);

  const okReport = checkOpenTypeLimits(exact8192);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.chars, 8192);
  assert.equal(okReport.violations.length, 0);

  const overReport = checkOpenTypeLimits(exact8192 + "c");
  assert.equal(overReport.ok, false);
  assert.equal(overReport.chars, 8193);
  assert.equal(overReport.violations.some((v) => v.kind === "chars" && v.actual === 8193), true);
});

test("exact row boundary: 160 rows passes, 161 rows fails", () => {
  const ok160 = Array.from({ length: OPENTYPE_MAX_ROWS }, (_, i) => `row_${i}`).join("\n");
  const okReport = checkOpenTypeLimits(ok160);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.rows, 160);

  const over161 = ok160 + "\nrow_160";
  const overReport = checkOpenTypeLimits(over161);
  assert.equal(overReport.ok, false);
  assert.equal(overReport.rows, 161);
  assert.equal(overReport.violations.some((v) => v.kind === "rows" && v.actual === 161), true);
});

test("exact line length boundary: 252 passes, 253 fails with lineNumber", () => {
  const ok252 = "short\n" + "x".repeat(OPENTYPE_MAX_LINE_LENGTH);
  const okReport = checkOpenTypeLimits(ok252);
  assert.equal(okReport.ok, true);
  assert.equal(okReport.maxLineLength, 252);

  const over253 = "short\n" + "x".repeat(OPENTYPE_MAX_LINE_LENGTH + 1);
  const overReport = checkOpenTypeLimits(over253);
  assert.equal(overReport.ok, false);
  assert.equal(overReport.maxLineLength, 253);
  assert.equal(overReport.longestLineNumber, 2);
  assert.equal(
    overReport.violations.some((v) => v.kind === "lineLength" && v.actual === 253 && v.lineNumber === 2),
    true,
  );
});

test("CRLF and LF line endings are normalized consistently", () => {
  const crlfOk = Array.from({ length: OPENTYPE_MAX_ROWS }, () => "k".repeat(10)).join("\r\n");
  const crlfOkReport = checkOpenTypeLimits(crlfOk);
  assert.equal(crlfOkReport.ok, true);
  assert.equal(crlfOkReport.rows, 160);
  assert.equal(crlfOkReport.maxLineLength, 10);

  const crlf252 = "z".repeat(252) + "\r\n" + "y".repeat(252);
  const crlf252Report = checkOpenTypeLimits(crlf252);
  assert.equal(crlf252Report.ok, true);
  assert.equal(crlf252Report.maxLineLength, 252);
  assert.equal(crlf252Report.rows, 2);

  const crlfOver = crlfOk + "\r\nextra";
  const crlfOverReport = checkOpenTypeLimits(crlfOver);
  assert.equal(crlfOverReport.ok, false);
  assert.equal(crlfOverReport.rows, 161);
});

test("all MSTRMND presets fit within OpenType limits", () => {
  assert.equal(MONO_HIGHLIGHT_PRESETS.length, 4);
  for (const preset of MONO_HIGHLIGHT_PRESETS) {
    const report = checkOpenTypeLimits(preset.code);
    assert.equal(report.ok, true, `Preset ${preset.id} exceeded OpenType limits: ${report.reason}`);
  }
});

test("createLimitFallbackFixture deterministically triggers fallback without losing base text", () => {
  const base = MONO_HIGHLIGHT_PRESETS[0].code;
  const fixture = createLimitFallbackFixture(base);
  assert.equal(fixture.startsWith(base), true);
  const report = checkOpenTypeLimits(fixture);
  assert.equal(report.ok, false);
  assert.equal(report.violations.some((v) => v.kind === "lineLength" && v.actual > 252), true);
});
