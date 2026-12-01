"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { buildComponentSource } from "@/lib/lab/export-component";
import { paramsToQuery, type LightFieldParams } from "@/lib/lab/light-field-params";
import { LightField, type LightFieldMode, type LightFieldStats } from "./light-field";
import { LightFieldControls } from "./light-field-controls";

const MODE_NOTE: Record<LightFieldMode, string> = {
  animated: "Live",
  static: "Still frame (reduced motion)",
  fallback: "Static gradient (WebGL2 unavailable)",
};

export function LightFieldLab({ initial }: { initial: LightFieldParams }) {
  const uid = useId();
  const [params, setParams] = useState(initial);
  const [open, setOpen] = useState(true);
  const [mode, setMode] = useState<LightFieldMode>("animated");
  const [stats, setStats] = useState<LightFieldStats | null>(null);
  const [message, setMessage] = useState("");
  const [manualCode, setManualCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Keep the URL in step with the look, so any state is a shareable link.
  useEffect(() => {
    const id = setTimeout(() => {
      const next = `${window.location.pathname}?${paramsToQuery(params)}`;
      if (next !== window.location.pathname + window.location.search) window.history.replaceState(null, "", next);
    }, 120);
    return () => clearTimeout(id);
  }, [params]);

  const say = useCallback((m: string) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 2600);
  }, []);

  const writeClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };

  const copyComponent = async () => {
    const src = buildComponentSource(params);
    if (await writeClipboard(src)) {
      setManualCode(null);
      say("Component copied. Paste it into components/light-field.tsx.");
    } else {
      setManualCode(src);
      say("Clipboard is blocked here. The code is below to copy by hand.");
    }
  };

  const copyLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?${paramsToQuery(params)}`;
    say((await writeClipboard(url)) ? "Link copied." : "Clipboard is blocked here.");
  };

  return (
    <main className="relative h-[calc(100dvh-53px)] min-h-[560px] overflow-hidden">
      <LightField params={params} className="absolute inset-0" onMode={setMode} onStats={setStats} />
      <div className="lf-copy-scrim pointer-events-none absolute inset-0" aria-hidden />

      <div className="pointer-events-none relative max-w-xl px-6 pt-14 sm:px-10 sm:pt-20">
        <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · Light field</p>
        <h1 className="mt-3 text-4xl font-medium tracking-tight text-foreground sm:text-5xl">
          Light that bends around your cursor.
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted-strong">
          A thin-film shader you can tune, share by link, and paste into any Next.js app.
        </p>
        <p className="mono mt-6 text-[11px] text-muted-strong" data-testid="mode-note">
          {MODE_NOTE[mode]}
          {mode === "animated" && stats ? ` · ${stats.fps} fps · ${Math.round(stats.scale * 100)}% res` : ""}
        </p>
      </div>

      <div className="absolute inset-x-3 bottom-3 z-10 flex flex-col items-end gap-2 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:top-4 sm:w-[340px]">
        <button
          type="button"
          className="chip pressable lf-chip lf-panel"
          aria-expanded={open}
          aria-controls={`${uid}-panel`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Hide controls" : "Show controls"}
        </button>
        <section
          id={`${uid}-panel`}
          aria-label="Light field controls"
          hidden={!open}
          className="lf-panel prism-card w-full overflow-y-auto border border-line-strong p-5 sm:max-h-full"
          style={{ maxHeight: "min(70dvh, 100%)" }}
        >
          <LightFieldControls params={params} onChange={setParams} />
          <div className="mt-6 flex flex-col gap-2">
            <button type="button" className="chrome-fill pressable px-4 py-2.5 text-[13px] font-medium" onClick={copyComponent}>
              Copy as component
            </button>
            <button type="button" className="chip pressable lf-chip justify-center" onClick={copyLink}>
              Copy link to this look
            </button>
          </div>
          <p role="status" aria-live="polite" className="mt-3 min-h-[1.25rem] text-[12px] text-muted-strong">
            {message}
          </p>
          {manualCode !== null && (
            <textarea
              readOnly
              aria-label="Component source"
              className="mono mt-2 h-40 w-full resize-y bg-surface p-2 text-[11px] text-foreground"
              value={manualCode}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </section>
      </div>
    </main>
  );
}
