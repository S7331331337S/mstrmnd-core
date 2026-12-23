import Link from "next/link";
import { ChromeField } from "@/chrome-field";

/**
 * Landing: the liquid shader IS the home page. The blob lives contained
 * inside a device-like frame — rotating, playable (drag a droplet through
 * it) — with nothing competing on the page. One small link at the bottom
 * is the only way in: /overview.
 */
export default function Page() {
  return (
    <main className="flex min-h-[calc(100dvh-53px)] flex-col px-5 py-5 sm:py-8">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
        {/* Device frame — the blob is contained in here, not full-bleed.
            The frame has a definite viewport height (not flex-1) so the
            h-full chain down to the shader iframe resolves: with a
            min-height-only ancestor, percentage heights collapse to 0 and
            the canvas never gets a box. */}
        <div className="h-[68dvh] min-h-[440px] rounded-[28px] border border-line-strong bg-surface p-2 shadow-[0_0_80px_rgba(216,216,216,0.06)] sm:rounded-[32px] sm:p-2.5">
          <div className="relative h-full overflow-hidden rounded-[20px] sm:rounded-[24px]">
            {/* Dispersion is pinned here (0.45 = faint fringe) rather than taken
                from CHROME_FIELD_DEFAULTS: main rewrote chrome-field-source.ts
                to live uniforms with the default still 0, and the landing
                branch is based on the older base — the shared default is
                reconciled separately. The landing blob itself must show the
                fringe. */}
            {/* Landing performance: draw on every display refresh (maxFps 0 = no 30 fps cap),
                start at 1.25x pixel density instead of up to 2x, and let the runtime lower the
                resolution further, down to about 1x, if frames keep missing the display cadence. Dispersion stays
                0.45 so the chrome fringe looks the same. Scoped to the landing only. */}
            <ChromeField
              className="h-full w-full"
              dispersion={0.45}
              runtime={{ maxFps: 0, maxDpr: 1.25, adaptive: true, minScale: 0.8 }}
            />
            <p className="pointer-events-none absolute left-4 top-3 mono text-[10px] uppercase tracking-[0.22em] text-muted-strong">
              MSTRMND · Design Lab
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-col items-center gap-2 pb-2 text-center">
          <p className="text-[11px] text-faint">Drag through the liquid — it follows your pointer.</p>
          <Link
            href="/overview"
            className="group inline-flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--signal)]"
          >
            Enter the lab
            <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
