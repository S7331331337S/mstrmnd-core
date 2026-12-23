import type { Metadata } from "next";
import { MercuryProgress } from "./mercury-progress";
import "./mercury-progress.css";

export const metadata: Metadata = {
  title: "Mercury Progress Ring · MSTRMND Design Lab",
  description: "Determinate agent-task progress ring in monochrome mercury, driven by Example data and main's shared Knob.",
  robots: { index: false, follow: false },
};

export default function MercuryProgressPage() {
  return <MercuryProgress />;
}
