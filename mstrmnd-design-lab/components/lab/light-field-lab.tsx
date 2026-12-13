"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  DEFAULT_UI,
  PRESETS,
  UI_STORAGE_KEY,
  matchPreset,
  paramsToQuery,
  type LightFieldParams,
  type UiMode,
} from "@/lib/lab/light-field-params";
import { LightField, type LightFieldMode } from "./light-field";

const loadControls = () => import("./light-field-controls").then((m) => m.LightFieldControls);

/** Controls (knobs, sliders, presets) ship in their own chunk, fetched on first reach for the tray. */
const LightFieldControls = dynamic(loadControls, {
  ssr: false,
  loading: () => <div className="lf-tray-loading mono text-[11px] text-muted-strong">Loading controller…</div>,
});

const MODE_NOTE: Record<LightFieldMode, string> = {
  animated: "Live",
  static: "Still frame (reduced motion)",
  fallback: "Static chrome (WebGL unavailable)",
};

function readStoredUi(): UiMode {
  try {
    const v = localStorage.getItem(UI_STORAGE_KEY);
    if (v === "knobs" || v === "sliders") return v;
  } catch {
    /* private mode or blocked storage */
  }
  return DEFAULT_UI;
}

function writeStoredUi(ui: UiMode) {
  try {
    localStorage.setItem(UI_STORAGE_KEY, ui);
  } catch {
    /* ignore */
  }
}

type BuildSource = typeof import("@/lib/lab/export-component").buildComponentSource;

/**
 * Writes text that isn't ready yet. ClipboardItem accepts a promise, so Safari
 * registers the write inside the user gesture and fills it once the text resolves.
 */
async function writePendingClipboard(text: Promise<string>) {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      return true;
    }
    await navigator.clipboard.writeText(await text);
    return true;
  } catch {
    return false;
  }
}

function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range";
}

export function LightFieldLab({
  initial,
  initialUi,
  debug = false,
}: {
  initial: LightFieldParams;
  initialUi: UiMode | null;
  debug?: boolean;
}) {
  const uid = useId();
  const [params, setParams] = useState(initial);
  const [ui, setUi] = useState<UiMode>(initialUi ?? DEFAULT_UI);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<LightFieldMode>("animated");
  const [backend, setBackend] = useState<"webgpu" | "webgl2" | null>(null);
  const [message, setMessage] = useState("");
  const [manualCode, setManualCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (initialUi) {
      writeStoredUi(initialUi);
      return;
    }
    setUi(readStoredUi());
  }, [initialUi]);

  useEffect(() => {
    const id = setTimeout(() => {
      const next = `${window.location.pathname}?${paramsToQuery(params, ui, debug)}`;
      if (next !== window.location.pathname + window.location.search) window.history.replaceState(null, "", next);
    }, 120);
    return () => clearTimeout(id);
  }, [params, ui, debug]);

  const setTray = useCallback((next: boolean) => {
    if (next) setMounted(true);
    setOpen(next);
  }, []);

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        setOpen(false);
        handleRef.current?.focus();
        return;
      }
      if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        setTray(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setTray]);

  const changeUi = useCallback((next: UiMode) => {
    setUi(next);
    writeStoredUi(next);
  }, []);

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

  const exporterRef = useRef<BuildSource | null>(null);
  const loadExporter = useCallback(
    () =>
      import("@/lib/lab/export-component").then((m) => {
        exporterRef.current = m.buildComponentSource;
        return m.buildComponentSource;
      }),
    [],
  );

  useEffect(() => {
    if (mounted) void loadExporter().catch(() => {});
  }, [mounted, loadExporter]);

  const copyComponent = async () => {
    const snapshot = params;
    const ready = exporterRef.current;
    let ok: boolean;
    let src: string;

    if (ready) {
      // Clipboard call happens before any await so Safari keeps the click's user activation.
      src = ready(snapshot);
      ok = await writeClipboard(src);
    } else {
      const srcPromise = loadExporter().then((build) => build(snapshot));
      ok = await writePendingClipboard(srcPromise);
      src = await srcPromise;
    }

    if (ok) {
      setManualCode(null);
      say("Component copied. Paste it into components/light-field.tsx.");
    } else {
      setManualCode(src);
      say("Clipboard is blocked here. The code is below to copy by hand.");
    }
  };

  const copyLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?${paramsToQuery(params, ui, debug)}`;
    say((await writeClipboard(url)) ? "Link copied." : "Clipboard is blocked here.");
  };

  const showNote = debug || mode !== "animated";
  const liveNote = mode === "animated" ? `Live · ${backend ?? "…"}` : MODE_NOTE[mode];
  const activeId = matchPreset(params);
  const lookName = PRESETS.find((p) => p.id === activeId)?.label ?? "Custom";
  const panelId = `${uid}-tray`;

  return (
    <main
      data-lab="light-field"
      data-tray={open ? "open" : "closed"}
      className="relative h-[calc(100dvh-52px)] min-h-[560px] overflow-hidden"
    >
      <LightField params={params} className="absolute inset-0" onMode={setMode} onBackend={setBackend} />
      <div className="lf-copy-scrim pointer-events-none absolute inset-0" aria-hidden />

      <div className="pointer-events-none relative max-w-xl px-6 pt-14 sm:px-10 sm:pt-20">
        <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Lab · Light field</p>
        <h1 className="mt-3 text-balance text-4xl font-medium tracking-tight text-foreground sm:text-5xl">
          Light that bends around your cursor.
        </h1>
        <p className="mt-4 max-w-md text-pretty text-[15px] leading-relaxed text-muted-strong">
          The same liquid-chrome field as the design lab shader, ready to tune, share by link, and paste into any Next.js app.
        </p>
        {showNote && (
          <p className="mono mt-6 text-[11px] text-muted-strong" data-testid="mode-note">
            {liveNote}
          </p>
        )}
      </div>

      <button
        ref={handleRef}
        type="button"
        className="lf-handle pressable"
        aria-expanded={open}
        aria-controls={panelId}
        aria-keyshortcuts="C"
        onPointerEnter={() => void loadControls()}
        onFocus={() => void loadControls()}
        onClick={() => setTray(!open)}
      >
        <span className="lf-handle-grip" aria-hidden />
        <span className="lf-handle-text">
          <span className="mono text-[10px] uppercase tracking-[0.2em] text-muted-strong">Controller</span>
          <span className="text-[13px] text-foreground">{lookName}</span>
        </span>
        <span className="sr-only">{open ? "Close controls" : "Open controls"}</span>
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        className="lf-tray-backdrop"
        onClick={() => setOpen(false)}
      />

      <section
        id={panelId}
        aria-label="Light field controls"
        inert={!open}
        className="lf-tray lf-panel prism-card flex flex-col overflow-hidden border border-line-strong"
      >
        <header className="lf-tray-header flex shrink-0 items-center justify-between gap-3 border-b border-line-strong">
          <span className="lf-tray-grabber" aria-hidden />
          <div className="flex min-w-0 flex-col">
            <span className="mono text-[10px] uppercase tracking-[0.2em] text-muted-strong">Controller</span>
            <span className="truncate text-[15px] font-medium text-foreground">{lookName}</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="chip pressable lf-chip lf-tray-close"
            onClick={() => {
              setOpen(false);
              handleRef.current?.focus();
            }}
          >
            Close
          </button>
        </header>

        <div className="lf-panel-body min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {mounted && <LightFieldControls params={params} onChange={setParams} ui={ui} onUiChange={changeUi} />}
        </div>

        <div className="lf-panel-footer shrink-0 border-t border-line-strong">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="chrome-fill pressable lf-touch px-4 text-[13px] font-medium" onClick={copyComponent}>
              Copy component
            </button>
            <button type="button" className="chip pressable lf-chip lf-touch justify-center" onClick={copyLink}>
              Copy link
            </button>
          </div>
          <p role="status" aria-live="polite" className="lf-panel-status mt-2 text-[12px] text-muted-strong">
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
        </div>
      </section>
    </main>
  );
}
