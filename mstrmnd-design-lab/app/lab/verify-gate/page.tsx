import type { Metadata } from "next";
import { VerifyGateWorkbench } from "./verify-gate";
import "./verify-gate.css";

export const metadata: Metadata = {
  title: "Fail-Closed Artifact Verifier · MSTRMND design lab",
  description:
    "Pre-execution static verification workbench modeled on zerolang v0.14.0 (zero verify / zero audit) with exact byte-offset inspection and digest-pinned exceptions.",
};

export default function VerifyGatePage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">
          Lab · static verification
        </p>
      </div>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-foreground">
        Verify every byte before execution.
      </h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#b5b5b8]">
        A deterministic, fail-closed pre-execution gate for agent-authored{" "}
        <code className="mono text-[#e8e8e8]">wasm32</code>,{" "}
        <code className="mono text-[#e8e8e8]">arm64</code>, and{" "}
        <code className="mono text-[#e8e8e8]">x86-64</code> artifacts. Inspect
        exact offending byte offsets, test digest-pinned{" "}
        <code className="mono text-[#e8e8e8]">exceptions.json</code>{" "}
        invalidation, and run a deterministic repair loop.
      </p>
      <VerifyGateWorkbench />
    </main>
  );
}
