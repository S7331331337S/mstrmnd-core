import type { Metadata } from "next";
import { DecisionInbox } from "./decision-inbox";
import "./decision-inbox.css";

export const metadata: Metadata = {
  title: "Decision Inbox · MSTRMND design lab",
  description: "One inbox for agent decisions: a visual before/after recap per decision, with a one-key toggle to the raw tool-call trace.",
};

export default function DecisionInboxPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · governed agent UI</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-foreground">Every agent decision, recapped. Every tool call, one key away.</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        Three example agent runs wait in one inbox. Each shows what the agent wants to change, before and after, and pressing{" "}
        <kbd className="mono">T</kbd> shows the exact tool call behind it. Approve, deny or hold; every resolved decision becomes a final,
        read-only receipt. Nothing here calls a model.
      </p>
      <DecisionInbox />
    </main>
  );
}
