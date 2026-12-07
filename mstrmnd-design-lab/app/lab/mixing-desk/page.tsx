import type { Metadata } from "next";
import { MixingDesk } from "./desk";
import "./desk.css";

export const metadata: Metadata = {
  title: "Agent at the mixing desk · MSTRMND design lab",
  description: "Tell the desk what you want and an agent turns the knobs. Grab any knob back and you win.",
};

export default function MixingDeskPage() {
  return (
    <main className="desk mx-auto max-w-6xl px-5 py-10">
      <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · agent-operable UI</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-foreground">Say how it should feel. The agent turns the knobs.</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        Every knob and fader is also a UI SDK tool, so an agent drives the same controls you do. What it moved stays outlined until you keep
        it. <span className="text-muted-strong">Undo agent</span> rolls back only its edits, and if you grab a control mid-turn, you win: its
        write is skipped.
      </p>
      <MixingDesk />
    </main>
  );
}
