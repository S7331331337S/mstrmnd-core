"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ShaderMessage } from "@/lib/shader/spec";

type Stats = Extract<ShaderMessage, { type: "stats" }> & { id: string; label: string };
const RenderContext = createContext({
  fps: 60, dpr: 1, paused: false,
  report: (_stats: Stats) => {}, clear: (_id: string) => {},
});
export const useRenderSettings = () => useContext(RenderContext);

export function RenderProvider({ children, toolbar = true }: { children: ReactNode; toolbar?: boolean }) {
  const [fps, setFps] = useState(60);
  const [dpr, setDpr] = useState(1);
  const [paused, setPaused] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const report = useCallback((next: Stats) => setStats(next), []);
  const clear = useCallback((id: string) => setStats((current) => current?.id === id ? null : current), []);
  return (
    <RenderContext.Provider value={{ fps, dpr, paused, report, clear }}>
      {toolbar && <div className="render-bar" aria-label="Render settings">
        <div className="render-readout mono" title="Frames submitted by the animation loop, not GPU execution time or guaranteed presented FPS">
          <span className={`status-dot ${stats && !paused ? "is-live" : ""}`} aria-hidden />
          {paused ? "Paused" : stats ? `${stats.backend.toUpperCase()} · ${stats.fps.toFixed(0)} submitted fps · ${stats.width} × ${stats.height}` : "Renderer idle / awaiting sample"}
        </div>
        <div className="render-actions">
          <label>Target <select aria-label="Target frame rate" value={fps} onChange={(e) => setFps(Number(e.target.value))}>
            {[30, 60, 120].map((n) => <option key={n} value={n}>{n} fps</option>)}
          </select></label>
          <label>Density <select aria-label="Pixel density" value={dpr} onChange={(e) => setDpr(Number(e.target.value))}>
            {[0.5, 1, 1.5, 2].map((n) => <option key={n} value={n}>{n}×</option>)}
          </select></label>
          <button type="button" className="workspace-button" aria-pressed={paused} onClick={() => setPaused((v) => !v)}>{paused ? "Resume" : "Pause"}</button>
        </div>
      </div>}
      {children}
    </RenderContext.Provider>
  );
}
