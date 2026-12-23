import type { Metadata } from "next";
import { MotionDecayLab } from "./motion-decay";
import "./motion-decay.css";

export const metadata: Metadata = {
  title: "Adaptive Motion Decay · MSTRMND design lab",
  description: "A panel entrance that gets faster on every visit and turns instant once you have seen it N times.",
};

export default function MotionDecayPage() {
  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · motion primitive</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-foreground">Motion that learns you have seen it.</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        The first visit gets the full entrance. Each later visit is quicker, and from visit N the panel simply appears.
        Turn the knobs to set the starting duration and N, press “Simulate visit” to step through, and “Reset visits” to start over.
      </p>
      <MotionDecayLab />
    </main>
  );
}
