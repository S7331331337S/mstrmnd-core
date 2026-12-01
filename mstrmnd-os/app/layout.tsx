import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import {
  GeistPixelSquare,
  GeistPixelGrid,
  GeistPixelCircle,
  GeistPixelTriangle,
  GeistPixelLine,
} from "geist/font/pixel";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

const siteUrl =
  process.env.VERCEL_ENV === "production" || !process.env.VERCEL_BRANCH_URL
    ? "https://core.mstrmnd.dev"
    : `https://${process.env.VERCEL_BRANCH_URL}`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "MSTRMND OS — Alliance",
  description:
    "Multi-Agent Mastermind OS — a private alliance of specialized minds, continuous, coordinated, and built to execute.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#050505" },
    { media: "(prefers-color-scheme: light)", color: "#f5f5f5" },
  ],
};

const fontVariables = [
  GeistSans.variable,
  GeistMono.variable,
  GeistPixelSquare.variable,
  GeistPixelGrid.variable,
  GeistPixelCircle.variable,
  GeistPixelTriangle.variable,
  GeistPixelLine.variable,
].join(" ");

/**
 * Theme boot: runs before paint so there's no flash. Reads the saved choice
 * ("light" | "dark" | "system", default "dark" — the brand ground) and sets
 * <html data-theme>. Static string, no user input.
 */
const THEME_BOOT = `(function(){try{var t=localStorage.getItem("mstrmnd:theme")||"dark";if(t==="system"){t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="dark"}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${fontVariables} h-full`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        {/* Vercel Web Analytics + Speed Insights (both enabled on the project). */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
