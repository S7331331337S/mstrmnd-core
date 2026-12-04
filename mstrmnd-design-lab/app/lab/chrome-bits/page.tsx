import type { Metadata } from "next";
import { ChromeBitsView } from "./chrome-bits-view";

export const metadata: Metadata = {
  title: "Chrome Bits — MSTRMND design lab",
  description: "Metallic wordmark, spotlight feature cards, and a reflective member badge — a client-ready lab demo.",
};

export default function ChromeBitsPage() {
  return <ChromeBitsView />;
}
