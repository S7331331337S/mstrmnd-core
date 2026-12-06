import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { briefExtractorFlag } from "@/lib/labs/flag";
import { BriefExtractor } from "./brief-extractor";
import "./brief-extractor.css";

export const metadata: Metadata = {
  title: "Brief in, proposal out — MSTRMND Labs",
  description: "Drop a client brief and get a one-page proposal skeleton.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function BriefExtractorPage() {
  // Flag off (always in production): the route does not exist.
  if (!(await briefExtractorFlag())) notFound();
  return <BriefExtractor />;
}
