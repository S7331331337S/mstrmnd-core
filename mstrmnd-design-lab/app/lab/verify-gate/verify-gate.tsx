"use client";

import { useMemo, useState } from "react";
import {
  applyAgentFix,
  createInitialFixtures,
  DEFAULT_EVAL_DATE,
  formatOffset,
  mutateArtifactByte,
  verifyArtifact,
  type ArtifactFixture,
  type ExceptionEntry,
  type GateStatus,
  type Verdict,
} from "@/lib/lab/verify-gate";

function verdictPillClass(verdict: Verdict): string {
  if (verdict === "Verified") return "vg-pill vg-pill--ok";
  if (verdict === "Pinned Exception") return "vg-pill vg-pill--pinned";
  return "vg-pill vg-pill--fail";
}

function gatePillClass(status: GateStatus): string {
  if (status === "pass") return "vg-pill vg-pill--ok";
  if (status === "pinned") return "vg-pill vg-pill--pinned";
  return "vg-pill vg-pill--fail";
}

function gateStatusLabel(status: GateStatus): string {
  if (status === "pass") return "PASS";
  if (status === "pinned") return "PINNED";
  return "FAIL";
}

function toPrintableAscii(byte: number): string {
  return byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : ".";
}

interface HexWindowRow {
  rowOffset: number;
  bytes: number[];
}

function buildHexWindow(
  binary: Uint8Array,
  focusOffset: number,
  bytesPerRow = 16,
  rowCount = 8
): HexWindowRow[] {
  const alignedFocus = Math.floor(focusOffset / bytesPerRow) * bytesPerRow;
  const maxStart = Math.max(
    0,
    Math.floor((binary.length - 1) / bytesPerRow) * bytesPerRow -
      (rowCount - 1) * bytesPerRow
  );
  // Put the focused row near the middle (row index 2) when possible
  const start = Math.max(0, Math.min(maxStart, alignedFocus - 2 * bytesPerRow));
  const rows: HexWindowRow[] = [];
  for (let r = 0; r < rowCount; r++) {
    const rowOffset = start + r * bytesPerRow;
    if (rowOffset >= binary.length) break;
    const bytes: number[] = [];
    for (let c = 0; c < bytesPerRow && rowOffset + c < binary.length; c++) {
      bytes.push(binary[rowOffset + c]);
    }
    rows.push({ rowOffset, bytes });
  }
  return rows;
}

export function VerifyGateWorkbench() {
  const initial = useMemo(() => createInitialFixtures(), []);
  const [fixtures, setFixtures] = useState<ArtifactFixture[]>(initial.fixtures);
  const [exceptions, setExceptions] = useState<ExceptionEntry[]>(
    initial.exceptions
  );
  // Default to shopify-price-sync (Refused, memory.grow at 0x00A4) so the first paint
  // immediately demonstrates fail-closed diagnostics + exact byte-offset hex inspection.
  const [selectedId, setSelectedId] = useState<string>("shopify-price-sync");
  const [repairedIds, setRepairedIds] = useState<Record<string, boolean>>({});
  const [mutatedIds, setMutatedIds] = useState<Record<string, boolean>>({});
  const [manualFocusOffset, setManualFocusOffset] = useState<number | null>(
    null
  );

  const reports = useMemo(
    () =>
      fixtures.map((f) =>
        verifyArtifact(f, { exceptions, evaluatedAt: DEFAULT_EVAL_DATE })
      ),
    [fixtures, exceptions]
  );

  const counts = useMemo(() => {
    let verified = 0;
    let refused = 0;
    let pinned = 0;
    for (const r of reports) {
      if (r.verdict === "Verified") verified++;
      else if (r.verdict === "Pinned Exception") pinned++;
      else refused++;
    }
    return { verified, refused, pinned };
  }, [reports]);

  const selectedFixture =
    fixtures.find((f) => f.id === selectedId) ?? fixtures[0];
  const selectedReport =
    reports.find((r) => r.artifactId === selectedFixture.id) ?? reports[0];

  const isRepaired = Boolean(repairedIds[selectedFixture.id]);
  const isMutated = Boolean(mutatedIds[selectedFixture.id]);

  // Active highlight span in the hex inspector
  const activeOffset =
    manualFocusOffset ??
    selectedReport.firstViolationOffset ??
    selectedFixture.repairPatch?.offset ??
    0;

  const activeViolationGate = selectedReport.gates.find(
    (g) =>
      g.violationOffset !== undefined &&
      (g.status === "fail" || g.status === "pinned") &&
      g.violationOffset === activeOffset
  );

  const highlightLength =
    activeViolationGate?.violationLength ??
    (isRepaired && selectedFixture.repairPatch?.offset === activeOffset
      ? selectedFixture.repairPatch.patchedBytes.length
      : isMutated && activeOffset === 0x0020
        ? 1
        : 4);

  const hexRows = useMemo(
    () => buildHexWindow(selectedFixture.binary, activeOffset, 16, 8),
    [selectedFixture.binary, activeOffset]
  );

  const disasmHint = selectedFixture.disassemblyHints[activeOffset];

  const fftException = exceptions.find(
    (e) => e.artifactId === "legacy-fft-kernel"
  );

  function selectFixture(id: string) {
    setSelectedId(id);
    setManualFocusOffset(null);
  }

  function handleApplyFix(id: string) {
    setFixtures((prev) =>
      prev.map((f) => (f.id === id ? applyAgentFix(f) : f))
    );
    setRepairedIds((prev) => ({ ...prev, [id]: true }));
    const target = fixtures.find((f) => f.id === id);
    if (target?.repairPatch) {
      setManualFocusOffset(target.repairPatch.offset);
    }
  }

  function handleResetFixture(id: string) {
    const fresh = createInitialFixtures();
    const orig = fresh.fixtures.find((f) => f.id === id);
    if (orig) {
      setFixtures((prev) => prev.map((f) => (f.id === id ? orig : f)));
    }
    if (id === "legacy-fft-kernel") {
      setExceptions(fresh.exceptions);
    }
    setRepairedIds((prev) => ({ ...prev, [id]: false }));
    setMutatedIds((prev) => ({ ...prev, [id]: false }));
    setManualFocusOffset(null);
  }

  function handleToggleExceptionEnabled() {
    setExceptions((prev) =>
      prev.map((e) =>
        e.artifactId === "legacy-fft-kernel"
          ? { ...e, enabled: !e.enabled }
          : e
      )
    );
  }

  function handleToggleExceptionExpiry() {
    setExceptions((prev) =>
      prev.map((e) =>
        e.artifactId === "legacy-fft-kernel"
          ? {
              ...e,
              expiresAt:
                e.expiresAt < DEFAULT_EVAL_DATE ? "2027-01-15" : "2026-12-19",
            }
          : e
      )
    );
  }

  function handleMutateFftByte() {
    setFixtures((prev) =>
      prev.map((f) =>
        f.id === "legacy-fft-kernel" ? mutateArtifactByte(f, 0x0020) : f
      )
    );
    setMutatedIds((prev) => ({
      ...prev,
      "legacy-fft-kernel": !prev["legacy-fft-kernel"],
    }));
    setManualFocusOffset(0x0020);
  }

  const auditJson = useMemo(() => {
    const payload = {
      tool: "zero audit (example data)",
      evaluatedAt: DEFAULT_EVAL_DATE,
      failClosed: true,
      summary: {
        total: reports.length,
        verified: counts.verified,
        refused: counts.refused,
        pinnedException: counts.pinned,
      },
      selectedArtifact: {
        id: selectedReport.artifactId,
        arch: selectedReport.arch,
        byteLength: selectedReport.byteLength,
        verdict: selectedReport.verdict,
        binarySha256: selectedReport.binarySha256,
        sourceSha256: selectedReport.sourceSha256,
        firstViolationOffset:
          selectedReport.firstViolationOffset !== null
            ? formatOffset(selectedReport.firstViolationOffset)
            : null,
        gates: selectedReport.gates.map((g) => ({
          id: g.id,
          status: g.status,
          ruleCode: g.ruleCode,
          violationOffset:
            g.violationOffset !== undefined
              ? formatOffset(g.violationOffset)
              : null,
          summary: g.summary,
        })),
      },
      exceptionsLedger: exceptions,
    };
    return JSON.stringify(payload, null, 2);
  }, [reports.length, counts, selectedReport, exceptions]);

  return (
    <div className="vg-root" data-testid="verify-gate-workbench">
      {/* Read-only summary bar */}
      <section className="vg-summary-bar" aria-label="Verification summary">
        <div className="vg-summary-counts">
          <span className="vg-pill vg-pill--ok" data-testid="count-verified">
            {counts.verified} Verified
          </span>
          <span className="vg-pill vg-pill--fail" data-testid="count-refused">
            {counts.refused} Refused
          </span>
          <span className="vg-pill vg-pill--pinned" data-testid="count-pinned">
            {counts.pinned} Pinned Exception
          </span>
        </div>
        <div className="vg-summary-meta">
          <span className="vg-badge-example" data-testid="example-data-badge">
            Example data
          </span>
          <span>Clock: {DEFAULT_EVAL_DATE}</span>
          <span>4 fail-closed gates · 0 live calls</span>
        </div>
      </section>

      <div className="vg-workbench">
        {/* Left: Artifact catalog */}
        <aside className="vg-panel" aria-label="Artifact catalog">
          <div className="vg-panel-header">
            <span className="vg-panel-title">Artifact catalog (6)</span>
            <span className="mono text-[11px] text-[#b5b5b8]">zero verify</span>
          </div>
          <ul className="vg-catalog-list">
            {fixtures.map((fixture) => {
              const rep = reports.find((r) => r.artifactId === fixture.id)!;
              const isSelected = fixture.id === selectedFixture.id;
              return (
                <li key={fixture.id} className="vg-catalog-li">
                <button
                  type="button"
                  className="vg-catalog-item"
                  aria-current={isSelected ? "true" : undefined}
                  data-testid={"fixture-" + fixture.id}
                  onClick={() => selectFixture(fixture.id)}
                >
                  <div className="vg-catalog-row">
                    <span className="vg-catalog-name">{fixture.name}</span>
                    <span className={verdictPillClass(rep.verdict)}>
                      {rep.verdict}
                    </span>
                  </div>
                  <div className="vg-catalog-meta">
                    <span>{fixture.arch}</span>
                    <span aria-hidden>·</span>
                    <span>{fixture.byteLength.toLocaleString("en-US")} B</span>
                    {rep.firstViolationOffset !== null && (
                      <>
                        <span aria-hidden>·</span>
                        <span>{formatOffset(rep.firstViolationOffset)}</span>
                      </>
                    )}
                  </div>
                </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right: Verification workbench */}
        <div className="vg-detail">
          {/* Artifact header + SHA-256 lock */}
          <section className="vg-panel" aria-label="Selected artifact">
            <div className="vg-panel-header">
              <span className="vg-panel-title">Pre-execution verdict</span>
              <span className="mono text-[11px] text-[#b5b5b8]">
                {selectedFixture.arch} ·{" "}
                {selectedFixture.byteLength.toLocaleString("en-US")} bytes
              </span>
            </div>
            <div className="vg-artifact-head">
              <div className="vg-artifact-head-top">
                <div>
                  <h2 className="vg-artifact-title" data-testid="selected-name">
                    {selectedFixture.name}
                  </h2>
                  <p className="vg-artifact-desc mt-1">
                    {selectedFixture.description}
                  </p>
                </div>
                <span
                  className={verdictPillClass(selectedReport.verdict)}
                  data-testid="selected-verdict"
                >
                  {selectedReport.verdict}
                </span>
              </div>

              <div className="vg-digest-grid">
                <div className="vg-digest-box">
                  <div className="vg-digest-label">Binary SHA-256</div>
                  <div
                    className="vg-digest-val"
                    data-testid="binary-sha256"
                  >
                    {selectedReport.binarySha256}
                  </div>
                </div>
                <div className="vg-digest-box">
                  <div className="vg-digest-label">.hex Source SHA-256</div>
                  <div
                    className="vg-digest-val"
                    data-testid="source-sha256"
                  >
                    {selectedReport.sourceSha256}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Four Fail-Closed Gates */}
          <section className="vg-panel" aria-label="Fail-closed verification gates">
            <div className="vg-panel-header">
              <span className="vg-panel-title">Four fail-closed gates</span>
              <span className="mono text-[11px] text-[#b5b5b8]">
                Click a failed gate to inspect offset
              </span>
            </div>
            <div className="vg-gates-grid">
              {selectedReport.gates.map((gate) => {
                const hasOffset = gate.violationOffset !== undefined;
                const cardClass = [
                  "vg-gate-card",
                  hasOffset ? "vg-gate-card--clickable" : "",
                  gate.status === "fail" ? "vg-gate-card--fail" : "",
                  gate.status === "pinned" ? "vg-gate-card--pinned" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                if (hasOffset) {
                  return (
                    <button
                      key={gate.id}
                      type="button"
                      className={cardClass}
                      data-testid={"gate-" + gate.id}
                      onClick={() =>
                        setManualFocusOffset(gate.violationOffset!)
                      }
                    >
                      <div className="vg-gate-top">
                        <span className="vg-gate-name">{gate.name}</span>
                        <span className={gatePillClass(gate.status)}>
                          {gateStatusLabel(gate.status)}
                        </span>
                      </div>
                      <div className="vg-gate-summary">{gate.summary}</div>
                      <div className="vg-gate-detail">{gate.detail}</div>
                      <span className="vg-gate-jump">
                        Inspect {formatOffset(gate.violationOffset!)} →
                      </span>
                    </button>
                  );
                }

                return (
                  <div
                    key={gate.id}
                    className={cardClass}
                    data-testid={"gate-" + gate.id}
                  >
                    <div className="vg-gate-top">
                      <span className="vg-gate-name">{gate.name}</span>
                      <span className={gatePillClass(gate.status)}>
                        {gateStatusLabel(gate.status)}
                      </span>
                    </div>
                    <div className="vg-gate-summary">{gate.summary}</div>
                    <div className="vg-gate-detail">{gate.detail}</div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Exact Byte-Offset Hex & Instruction Inspector */}
          <section className="vg-panel" aria-label="Hex and instruction inspector">
            <div className="vg-hex-toolbar">
              <span className="vg-panel-title">
                Byte-offset hex inspector · Focus{" "}
                <strong
                  className="text-[#f2f2f2] vg-offset-literal"
                  data-testid="hex-focus-offset"
                >
                  {formatOffset(activeOffset)}
                </strong>
              </span>
              <div className="vg-hex-jumps">
                <button
                  type="button"
                  className="vg-btn vg-btn--sm"
                  onClick={() => setManualFocusOffset(0)}
                >
                  0x0000 Header
                </button>
                {selectedReport.firstViolationOffset !== null && (
                  <button
                    type="button"
                    className="vg-btn vg-btn--sm"
                    onClick={() =>
                      setManualFocusOffset(selectedReport.firstViolationOffset)
                    }
                  >
                    Jump {formatOffset(selectedReport.firstViolationOffset)}
                  </button>
                )}
                {selectedFixture.repairPatch &&
                  selectedReport.firstViolationOffset === null && (
                    <button
                      type="button"
                      className="vg-btn vg-btn--sm"
                      onClick={() =>
                        setManualFocusOffset(
                          selectedFixture.repairPatch!.offset
                        )
                      }
                    >
                      Patched {formatOffset(selectedFixture.repairPatch.offset)}
                    </button>
                  )}
              </div>
            </div>

            <div className="vg-hex-wrap" tabIndex={0} role="region" aria-label="Hex dump scrollable view">
              <table className="vg-hex-table" aria-label="Binary hex dump">
                <tbody>
                  {hexRows.map((row) => {
                    const rowContainsFocus =
                      activeOffset >= row.rowOffset &&
                      activeOffset < row.rowOffset + 16;
                    return (
                      <tr
                        key={row.rowOffset}
                        className={rowContainsFocus ? "vg-hex-row--focus" : ""}
                      >
                        <td className="vg-hex-offset">
                          {formatOffset(row.rowOffset)}
                        </td>
                        <td className="vg-hex-bytes">
                          {row.bytes.map((b, idx) => {
                            const addr = row.rowOffset + idx;
                            const inSpan =
                              addr >= activeOffset &&
                              addr < activeOffset + highlightLength;
                            let highlightClass = "";
                            if (inSpan) {
                              if (isMutated && activeOffset === 0x0020) {
                                highlightClass = "vg-byte--mutated";
                              } else if (
                                isRepaired &&
                                selectedReport.verdict === "Verified"
                              ) {
                                highlightClass = "vg-byte--fixed";
                              } else if (
                                selectedReport.verdict === "Pinned Exception" &&
                                addr >=
                                  (selectedReport.firstViolationOffset ?? -1) &&
                                addr <
                                  (selectedReport.firstViolationOffset ?? -1) +
                                    4
                              ) {
                                highlightClass = "vg-byte--pinned";
                              } else if (
                                selectedReport.firstViolationOffset !== null &&
                                addr >= selectedReport.firstViolationOffset &&
                                addr <
                                  selectedReport.firstViolationOffset +
                                    highlightLength
                              ) {
                                highlightClass = "vg-byte--fail";
                              }
                            }
                            return (
                              <span
                                key={addr}
                                data-offset={formatOffset(addr)}
                                data-highlighted={
                                  highlightClass ? "true" : undefined
                                }
                                className={[
                                  "vg-byte",
                                  idx === 7 ? "vg-byte--gap" : "",
                                  highlightClass,
                                ]
                                  .filter(Boolean)
                                  .join(" ")}
                              >
                                {b.toString(16).padStart(2, "0")}
                              </span>
                            );
                          })}
                        </td>
                        <td className="vg-hex-ascii">
                          {row.bytes.map(toPrintableAscii).join("")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="vg-disasm-callout" data-testid="disasm-callout">
              <div>
                <span className="text-[#b5b5b8]">
                  {formatOffset(activeOffset)}:
                </span>{" "}
                <span className="text-[#f2f2f2]">
                  {disasmHint?.mnemonic ?? "static instruction stream"}
                </span>
              </div>
              <div className="text-[#b5b5b8]">
                {disasmHint?.comment ??
                  (selectedReport.verdict === "Verified"
                    ? "Verified clean static region"
                    : "Inspecting binary bytes")}
              </div>
            </div>
          </section>

          {/* Deterministic Agent Repair Loop (for repairable Refused fixtures) */}
          {selectedFixture.repairPatch && (
            <section className="vg-panel" aria-label="Agent repair loop">
              <div className="vg-panel-header">
                <span className="vg-panel-title">
                  Deterministic agent repair loop
                </span>
                <span className="mono text-[11px] text-[#b5b5b8]">
                  Offset {formatOffset(selectedFixture.repairPatch.offset)}
                </span>
              </div>
              <div className="vg-actions-body">
                <p className="text-[13px] leading-relaxed text-[#c4c4c5]">
                  {selectedFixture.repairPatch.description}
                </p>
                <div className="mono text-[12px] text-[#b5b5b8]">
                  Patch:{" "}
                  <span className="text-[#e49393]">
                    {selectedFixture.repairPatch.originalBytes
                      .map((b) => b.toString(16).padStart(2, "0"))
                      .join(" ")}
                  </span>{" "}
                  →{" "}
                  <span className="text-[#6ef7c0]">
                    {selectedFixture.repairPatch.patchedBytes
                      .map((b) => b.toString(16).padStart(2, "0"))
                      .join(" ")}
                  </span>
                </div>
                <div className="vg-btn-row">
                  <button
                    type="button"
                    className="vg-btn vg-btn--primary"
                    data-testid="apply-agent-fix"
                    disabled={isRepaired}
                    onClick={() => handleApplyFix(selectedFixture.id)}
                  >
                    {isRepaired ? "Agent fix applied" : "Apply agent fix"}
                  </button>
                  <button
                    type="button"
                    className="vg-btn"
                    data-testid="reset-fixture"
                    disabled={!isRepaired}
                    onClick={() => handleResetFixture(selectedFixture.id)}
                  >
                    Reset fixture
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Digest-Pinned exceptions.json Controls (for legacy-fft-kernel) */}
          {selectedFixture.id === "legacy-fft-kernel" && fftException && (
            <section
              className="vg-panel"
              aria-label="Digest-pinned exception ledger"
            >
              <div className="vg-panel-header">
                <span className="vg-panel-title">
                  exceptions.json pin ({fftException.id})
                </span>
                <span className="mono text-[11px] text-[#b5b5b8]">
                  Fail-closed on disable, expiry, or byte drift
                </span>
              </div>
              <div className="vg-actions-body">
                <div className="vg-exc-grid">
                  <div>
                    <div className="vg-exc-k">Owner</div>
                    <div className="vg-exc-v">{fftException.owner}</div>
                  </div>
                  <div>
                    <div className="vg-exc-k">Expiry</div>
                    <div className="vg-exc-v" data-testid="exception-expiry">
                      {fftException.expiresAt}{" "}
                      {fftException.expiresAt < DEFAULT_EVAL_DATE
                        ? "(EXPIRED)"
                        : "(ACTIVE)"}
                    </div>
                  </div>
                  <div>
                    <div className="vg-exc-k">Pinned Artifact SHA-256</div>
                    <div className="vg-exc-v">
                      {fftException.artifactSha256}
                    </div>
                  </div>
                  <div>
                    <div className="vg-exc-k">Digest Lock Status</div>
                    <div className="vg-exc-v" data-testid="digest-lock-status">
                      {fftException.artifactSha256 ===
                      selectedReport.binarySha256
                        ? "MATCH — binary matches pinned digest"
                        : "MISMATCH — binary mutated; pin invalidated"}
                    </div>
                  </div>
                </div>
                <div className="vg-btn-row">
                  <button
                    type="button"
                    className="vg-btn vg-btn--primary"
                    data-testid="toggle-pin-enabled"
                    onClick={handleToggleExceptionEnabled}
                  >
                    {fftException.enabled ? "Disable pin" : "Enable pin"}
                  </button>
                  <button
                    type="button"
                    className="vg-btn"
                    data-testid="toggle-pin-expiry"
                    onClick={handleToggleExceptionExpiry}
                  >
                    {fftException.expiresAt < DEFAULT_EVAL_DATE
                      ? "Restore expiry (2027-01-15)"
                      : "Expire pin (2026-12-19)"}
                  </button>
                  <button
                    type="button"
                    className="vg-btn"
                    data-testid="mutate-fft-byte"
                    onClick={handleMutateFftByte}
                  >
                    {isMutated
                      ? "Revert byte at 0x0020"
                      : "Mutate byte at 0x0020"}
                  </button>
                  <button
                    type="button"
                    className="vg-btn"
                    data-testid="reset-fft"
                    onClick={() => handleResetFixture("legacy-fft-kernel")}
                  >
                    Reset fixture
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Expandable read-only JSON audit report */}
          <details className="vg-audit-details" data-testid="audit-report">
            <summary className="vg-audit-summary">
              <span>Audit receipt (read-only zero audit JSON)</span>
              <span className="text-[#b5b5b8]">Expand ▾</span>
            </summary>
            <pre className="vg-audit-pre" tabIndex={0} aria-label="Read-only JSON audit report">
              <code>{auditJson}</code>
            </pre>
          </details>
        </div>
      </div>
    </div>
  );
}
