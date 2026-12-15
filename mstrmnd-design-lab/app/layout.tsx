import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import Link from "next/link";
import { SiteFooter } from "@/app/_components/site-footer";
import { ExperienceToggle } from "@/app/_components/experience/experience-toggle";
import { VividBackdrop } from "@/app/_components/experience/vivid-backdrop";
import { EXPERIENCE_BOOT_SCRIPT } from "@/app/_components/experience/experience-store";
import "./globals.css";

export const metadata: Metadata = {
  title: "MSTRMND design lab",
  description: "Liquid-chrome palette, mercury shader, and UI SDK primitives.",
};

const LINKS = [
  ["/", "Overview"],
  ["/shader", "Shader"],
  ["/lab/light-field", "Light field"],
  ["/gradients", "Gradients"],
  ["/states", "States"],
  ["/genui", "genUI"],
  ["/uisdk", "UI SDK"],
  ["/controls", "Controls"],
  ["/lab/chrome-bits", "Chrome Bits"],
  ["/lab/mixing-desk", "Mixing desk"],
] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} dark bg-background`}
      data-theme="dark"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: EXPERIENCE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <VividBackdrop />
        <header className="sticky top-0 z-20 border-b border-line bg-background/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
            <Link href="/" className="display-pixel text-[13px] tracking-[0.14em] text-foreground">
              MSTRMND · DESIGN LAB
            </Link>
            <nav className="flex flex-wrap items-center gap-1">
              {LINKS.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className="nav-item px-2.5 py-1 text-[12px] text-muted hover:text-foreground"
                >
                  {label}
                </Link>
              ))}
            </nav>
            <ExperienceToggle />
          </div>
          <div className="spectrum-rail h-px w-full" aria-hidden />
        </header>
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
