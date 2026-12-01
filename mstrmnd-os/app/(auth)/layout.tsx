import Link from "next/link";
import { PixelWordmark } from "@/app/_components/pixel-wordmark";
import { AsciiMark } from "@/app/_components/ascii-mark";
import { ClassicAuthLayout } from "@/app/_components/classic/auth-layout";
import { redesignFlag } from "@/lib/flags";
import { ChromeField } from "@/app/_components/os/chrome-field";

const TENETS = [
  ["Orchestrated", "Maestro hands work to Researcher, Critic and Memory-Keeper."],
  ["Remembered", "A shared Third-Mind carries context across every session."],
  ["Supervised", "Consequential actions stop and wait for your approval."],
];

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  if (!(await redesignFlag())) return <ClassicAuthLayout>{children}</ClassicAuthLayout>;
  return (
    <div className="relative grid min-h-dvh grid-cols-1 lg:grid-cols-[1.1fr_1fr]">
      <ChromeField className="absolute inset-0 z-0" film={2} />
      <div className="dot-grid fade-mask-b pointer-events-none absolute inset-0 z-[1] opacity-[0.08]" />
      <aside className="relative z-[2] hidden flex-col justify-between overflow-hidden border-r border-line p-10 lg:flex">
        <Link href="/" className="relative z-[2] flex items-center gap-3">
          <span className="h-2 w-2 rounded-full bg-accent pulse" />
          <PixelWordmark animate={false} />
          <span className="label-legible">/ OS</span>
        </Link>
        <div className="relative z-[2] flex max-w-[560px] flex-col gap-8">
          <div
            className="pointer-events-none absolute -inset-x-6 -inset-y-4 bg-[radial-gradient(110%_80%_at_50%_50%,color-mix(in_oklch,var(--background)_78%,transparent)_0%,color-mix(in_oklch,var(--background)_52%,transparent)_40%,transparent_72%)]"
            aria-hidden
          />
          <div className="relative flex flex-col gap-8">
            <AsciiMark fit tagline="intelligence layer · not the model" />
            <p className="display-pixel text-[28px] leading-[1.15] text-foreground">
              A private alliance of specialized minds. Continuous, coordinated, built to execute.
            </p>
            <ul className="grid grid-cols-3 gap-6">
              {TENETS.map(([t, d]) => (
                <li key={t} className="flex flex-col gap-1.5 border-t border-line-strong pt-3">
                  <span className="label-legible !text-foreground">{t}</span>
                  <span className="text-[13px] leading-relaxed text-muted">{d}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <span className="label-legible relative z-[2]">Human approval is a hard stop</span>
      </aside>

      <div className="relative z-[2] flex min-h-dvh flex-col">
        <header className="flex h-14 items-center px-6 lg:hidden">
          <Link href="/" className="flex items-center gap-3">
            <span className="h-2 w-2 rounded-full bg-accent pulse" />
            <PixelWordmark animate={false} />
            <span className="label-legible">/ OS</span>
          </Link>
        </header>
        <main className="flex flex-1 items-center justify-center px-6 py-10">
          <div className="spectrum-glow rise w-full max-w-sm bg-background/80 p-6 lg:p-7">{children}</div>
        </main>
        <footer className="flex items-center justify-between px-6 pb-6 lg:px-10">
          <span className="label-legible">MSTRMND OS</span>
          <span className="label-legible hidden sm:inline">eve · AI Gateway · Vercel Workflows</span>
        </footer>
      </div>
    </div>
  );
}
