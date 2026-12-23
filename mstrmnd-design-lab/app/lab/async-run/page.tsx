import type { Metadata } from "next";
import { AsyncRunClient } from "./async-run-client";

export const metadata: Metadata = {
  title: "Async Tool Run View · MSTRMND Design Lab",
  description:
    "Fixture-driven transcript showing async background tools landing late results in place, toolCallConcurrency queueing, per-caller MCP allowlists, and read-only selectPendingApprovals.",
};

export default function AsyncRunPage() {
  return <AsyncRunClient />;
}
