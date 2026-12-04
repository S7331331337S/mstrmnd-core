import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { steerFlag } from "@/lib/labs/steer/flag";
import { SteerRun } from "./steer-run";
import "./steer.css";

export const metadata: Metadata = {
  title: "Redirect the agent while it works — MSTRMND Labs",
  description: "Steer a running agent or queue a follow-up without starting over.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function SteerPage() {
  // Flag off (always in production): the route does not exist.
  if (!(await steerFlag())) notFound();
  return <SteerRun />;
}
