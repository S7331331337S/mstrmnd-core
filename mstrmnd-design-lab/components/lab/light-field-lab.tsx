"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRenderSettings } from "@/components/workspace/render-settings";
import { buildComponentSource } from "@/lib/lab/export-component";
import {
  DEFAULT_UI,
  DEFAULT_PARAMS,
  UI_STORAGE_KEY,
  paramsToQuery,
  type LightFieldParams,
  type UiMode,
} from "@/lib/lab/light-field-params";
import { LightField, type LightFieldMode } from "./light-field";
import { LightFieldControls } from "./light-field-controls";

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

export function LightFieldLab({
  initial,
  initialUi,
  debug = false,
}: {
  initial: LightFieldParams;
  initialUi: UiMode | null;
  debug?: boolean;
}) {
  const { fps, dpr, paused } = useRenderSettings();
  const uid = useId();
  const [params, setParams] = useState(initial);
  const [ui, setUi] = useState<UiMode>(initialUi ?? DEFAULT_UI);
  const [open, setOpen] = useState(true);
  const [mode, setMode] = useState<LightFieldMode>("animated");
  const [backend, setBackend] = useState<"webgpu" | "webgl2" | null>(null);
  const [message, setMessage] = useState("");
  const [manualCode, setManualCode] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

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

  const copyComponent = async () => {
    const src = buildComponentSource(params, { fps, dpr });
    if (await writeClipboard(src)) {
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

  const liveNote = mode !== "animated" ? MODE_NOTE[mode] : paused ? "Paused" : backend ? `Live · ${backend}` : "Initializing renderer…";

  return (
    <main data-lab="light-field" className="studio-page">
      <header className="studio-heading">
        <div><p className="workspace-eyebrow">Workspace / Studio</p><h1>Light field <span>001</span></h1></div>
        <button type="button" className="workspace-button" onClick={() => setParams({ ...DEFAULT_PARAMS })}>Reset look</button>
      </header>
      <div className={`studio-desk ${open ? "" : "inspector-closed"}`}>
        <section className="studio-stage" aria-label="Light field canvas">
          <div className="studio-stage-bar mono"><span>LIQUID CHROME / LIVE CANVAS</span><span data-testid="mode-note">{liveNote}</span></div>
          <div className="studio-canvas"><LightField params={params} className="absolute inset-0" onMode={setMode} onBackend={setBackend} /></div>
          <div className="studio-stage-footer"><span>Move the pointer through the field.</span><span>WGSL / GLSL</span></div>
        </section>
      <div className="studio-inspector">
        <button
          type="button"
          className="workspace-button studio-inspector-toggle"
          aria-expanded={open}
          aria-controls={`${uid}-panel`}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Inspector −" : "Inspector +"}
        </button>
        <section
          id={`${uid}-panel`}
          aria-label="Light field controls"
          hidden={!open}
          className="lf-panel studio-inspector-panel"
        >
          <div className="lf-panel-body min-h-0 flex-1 overflow-y-auto">
            <LightFieldControls params={params} onChange={setParams} ui={ui} onUiChange={changeUi} />
          </div>
          <div className="lf-panel-footer shrink-0 border-t border-line-strong">
            <div className="flex flex-col gap-2">
              <button type="button" className="chrome-fill pressable px-4 py-2.5 text-[13px] font-medium" onClick={copyComponent}>
                Copy as component
              </button>
              <button type="button" className="chip pressable lf-chip justify-center" onClick={copyLink}>
                Copy link to this look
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
      </div>
      </div>
      <p className="studio-note mono">TARGET ≠ GUARANTEE · 120 fps needs a compatible display and a frame budget below 8.33 ms. Lower density to reduce GPU load. Reduced motion stays static.</p>
    </main>
  );
}
