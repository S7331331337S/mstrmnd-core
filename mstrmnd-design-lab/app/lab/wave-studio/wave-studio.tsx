"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Knob } from "@/app/_components/controls/knob";
import type { ControlSpec } from "@/lib/controls";
import { DEFAULT_PARAMS, GRID_H, GRID_W, contourPaths, type WaveParams } from "@/lib/lab/wave-studio";
import { OCEAN_DEFAULT_TIME_MS, OCEAN_WASM_BYTES, type OceanLoadResult } from "@/lib/lab/ocean-wasm";
import type { Engine, EngineState, SimMode } from "@/lib/lab/wave-engine";

type NumSpec = Extract<ControlSpec, { type: "number" }>;
type Key = keyof WaveParams;

const KNOBS: { key: Key; spec: NumSpec; hint: string }[] = [
  { key: "energy", spec: { type: "number", key: "energy", label: "Wave Energy", min: 0, max: 1, step: 0.01, value: DEFAULT_PARAMS.energy }, hint: "Pulse strength / swell height" },
  { key: "damping", spec: { type: "number", key: "damping", label: "Damping", min: 0, max: 1, step: 0.01, value: DEFAULT_PARAMS.damping }, hint: "Ripple decay / swell smoothing" },
  { key: "specular", spec: { type: "number", key: "specular", label: "Specular", min: 0, max: 1, step: 0.01, value: DEFAULT_PARAMS.specular }, hint: "Brightness of the highlights" },
  { key: "fringe", spec: { type: "number", key: "fringe", label: "Fringe", min: 0, max: 1, step: 0.01, value: 0 }, hint: "Edge dispersion, 0.00 is monochrome" },
];

type Mode = "loading" | "live" | "reduced" | "nogpu";
type SwellStatus = "idle" | "loading" | "ready" | "refused";

function Poster({ reason }: { reason: string }) {
  const paths = useMemo(() => contourPaths(), []);
  return (
    <div className="ws-poster" data-poster role="img" aria-label="Static mercury contour drawing of frozen ripples">
      <svg viewBox={"0 0 " + GRID_W + " " + GRID_H} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="ws-pg" cx="40%" cy="45%" r="75%">
            <stop offset="0" stopColor="#262626" />
            <stop offset="1" stopColor="#0a0a0a" />
          </radialGradient>
        </defs>
        <rect width={GRID_W} height={GRID_H} fill="url(#ws-pg)" />
        {paths.map((p, i) => (
          <path
            key={p.level}
            d={p.d}
            fill="none"
            stroke={p.level > 0 ? "#e4e4e4" : "#8a8a8c"}
            strokeWidth={0.35 + (i % 3) * 0.12}
            strokeLinecap="round"
            opacity={0.55 + Math.abs(p.level) * 1.2}
          />
        ))}
      </svg>
      <p className="ws-poster-note" data-poster-note>
        {reason}
      </p>
    </div>
  );
}

export function WaveStudio() {
  const uid = useId();
  const [params, setParams] = useState<WaveParams>({ ...DEFAULT_PARAMS });
  const paramsRef = useRef(params);
  const [mode, setMode] = useState<Mode>("loading");
  const [simMode, setSimMode] = useState<SimMode>("ripple");
  const [engineState, setEngineState] = useState<EngineState | null>(null);

  const [swellStatus, setSwellStatus] = useState<SwellStatus>("idle");
  const [swellError, setSwellError] = useState<string | null>(null);
  const [simulateDrift, setSimulateDrift] = useState(false);
  const [swellStepMs, setSwellStepMs] = useState<number | null>(null);
  const [swellTimeMs, setSwellTimeMs] = useState<number>(OCEAN_DEFAULT_TIME_MS);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    paramsRef.current = params;
    engineRef.current?.redraw();
  }, [params]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    const setup = async () => {
      if (mq.matches) {
        setMode("reduced");
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      // Route-only lazy load: the engine and renderer ship in a chunk fetched just for this page.
      const mod = await import("@/lib/lab/wave-engine");
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const engine = mod.createEngine({
        canvas,
        getParams: () => paramsRef.current,
        onState: (s) => {
          setEngineState(s);
          if (s.simMode === "swell") {
            setSwellTimeMs(s.swellTimeMs);
            if (s.lastStepMs !== null) setSwellStepMs(s.lastStepMs);
          }
        },
      });
      if (!engine) {
        setMode("nogpu");
        return;
      }
      engineRef.current = engine;
      setMode("live");
      const io = new IntersectionObserver(
        (entries) => {
          const e = entries[0];
          engine.setVisible(e.isIntersecting && e.intersectionRatio > 0.05);
        },
        { threshold: [0, 0.05, 0.5] },
      );
      if (frameRef.current) io.observe(frameRef.current);
      const onVis = () => {
        if (document.hidden) {
          if (engine.state().simMode === "swell") {
            engine.pauseSwell();
          } else {
            engine.settle();
          }
        }
      };
      document.addEventListener("visibilitychange", onVis);
      const onResize = () => {
        const r = canvas.getBoundingClientRect();
        const d = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(r.width * d));
        canvas.height = Math.max(1, Math.round(r.height * d));
        engine.redraw();
      };
      window.addEventListener("resize", onResize);
      cleanup = () => {
        io.disconnect();
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("resize", onResize);
        engine.dispose();
        engineRef.current = null;
      };
    };
    void setup();
    const onMq = () => {
      if (mq.matches) {
        cleanup?.();
        cleanup = undefined;
        setMode("reduced");
      }
    };
    mq.addEventListener("change", onMq);
    return () => {
      cancelled = true;
      mq.removeEventListener("change", onMq);
      cleanup?.();
    };
  }, []);

  const loadSwell = useCallback(
    async (drift: boolean, initialTimeMs: number) => {
      const seq = ++loadSeqRef.current;
      setSwellStatus("loading");
      setSwellError(null);
      engineRef.current?.pauseSwell();
      const { loadOceanWasm } = await import("@/lib/lab/ocean-wasm");
      const result: OceanLoadResult = await loadOceanWasm({ simulateHashDrift: drift });
      if (seq !== loadSeqRef.current) return;
      if (!result.ok) {
        engineRef.current?.setSwellRunner(null);
        setSwellStatus("refused");
        setSwellError(result.message);
        setSwellStepMs(null);
        return;
      }
      const eng = engineRef.current;
      if (eng) {
        eng.setSwellRunner(result.runner);
        eng.setSimMode("swell");
        const stepMs = eng.stepSwell(initialTimeMs);
        setSwellStepMs(stepMs);
      } else {
        // Reduced motion / no-GPU path: verified cleanly, stays at 0 rAF static fallback.
        const frame = result.runner.step(initialTimeMs);
        setSwellStepMs(frame.stepMs);
      }
      setSwellStatus("ready");
      setSwellError(null);
    },
    [],
  );

  const selectSimMode = useCallback(
    (next: SimMode) => {
      if (next === simMode) return;
      setSimMode(next);
      if (next === "ripple") {
        engineRef.current?.setSimMode("ripple");
      } else {
        engineRef.current?.setSimMode("swell");
        if (swellStatus === "idle") {
          void loadSwell(simulateDrift, OCEAN_DEFAULT_TIME_MS);
        } else if (swellStatus === "ready") {
          engineRef.current?.stepSwell(swellTimeMs);
        }
      }
    },
    [simMode, swellStatus, simulateDrift, swellTimeMs, loadSwell],
  );

  const toggleHashDrift = useCallback(() => {
    const next = !simulateDrift;
    setSimulateDrift(next);
    void loadSwell(next, swellTimeMs);
  }, [simulateDrift, swellTimeMs, loadSwell]);

  const drop = useCallback((nx: number, ny: number) => {
    engineRef.current?.pulse(nx, ny);
  }, []);

  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (simMode !== "ripple") return;
    const r = e.currentTarget.getBoundingClientRect();
    drop((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (simMode !== "ripple") return;
    if (["Enter", " ", "Spacebar", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      drop(0.5, 0.5);
    }
  };

  const toggleSwellPlay = () => {
    if (mode !== "live" || swellStatus !== "ready") return;
    if (engineState?.swellPlaying) {
      engineRef.current?.pauseSwell();
    } else {
      engineRef.current?.playSwell();
    }
  };

  const onScrub = (seconds: number) => {
    if (mode !== "live" || swellStatus !== "ready") return;
    const ms = Math.round(seconds * 1000);
    setSwellTimeMs(ms);
    const stepMs = engineRef.current?.stepSwell(ms) ?? null;
    if (stepMs !== null) setSwellStepMs(stepMs);
  };

  const live = mode === "live" || mode === "loading";
  const showSwellPoster = simMode === "swell" && swellStatus === "refused";
  const showStaticPoster = mode === "reduced" || mode === "nogpu" || showSwellPoster;

  const posterReason =
    showSwellPoster && swellError
      ? swellError
      : mode === "reduced"
        ? "Static contour shown because reduced motion is on. The tank stays still instead of animating."
        : "Static contour shown because this browser could not open a WebGL2 or Canvas drawing surface.";

  const rippleStatus = engineState?.running ? "Rippling" : "Still";
  const swellBadge =
    mode === "reduced" || mode === "nogpu"
      ? "Static"
      : swellStatus === "refused"
        ? "Refused"
        : swellStatus === "loading"
          ? "Verifying"
          : engineState?.swellPlaying
            ? "Playing"
            : "Paused";

  const scrubId = uid + "-swell-scrub";

  return (
    <div
      className="ws"
      data-wave-studio
      data-mode={mode}
      data-sim-mode={simMode}
      data-running={engineState?.running ? "true" : "false"}
      data-renderer={engineState?.renderer ?? "none"}
      data-pulses={engineState?.pulses ?? 0}
      data-swell-status={swellStatus}
      data-swell-time-ms={Math.round(swellTimeMs)}
    >
      <div className="ws-layout">
        <div className="ws-tank-col">
          <div className="ws-mode-bar" role="group" aria-label="Simulation mode">
            <button
              type="button"
              className="ws-mode-btn"
              data-sim-mode-btn="ripple"
              aria-pressed={simMode === "ripple"}
              onClick={() => selectSimMode("ripple")}
            >
              Ripple
            </button>
            <button
              type="button"
              className="ws-mode-btn"
              data-sim-mode-btn="swell"
              aria-pressed={simMode === "swell"}
              onClick={() => selectSimMode("swell")}
            >
              Swell (ocean-wasm)
            </button>
          </div>

          <div className="ws-tank" ref={frameRef} data-tank>
            <div
              className={"ws-surface" + (simMode === "swell" ? " ws-surface-swell" : "")}
              data-surface
              role={simMode === "ripple" && !showStaticPoster ? "button" : "img"}
              tabIndex={simMode === "ripple" && !showStaticPoster ? 0 : undefined}
              aria-label={
                simMode === "ripple"
                  ? "Wave tank. Press Enter, Space or an arrow key to drop a pulse in the center."
                  : "Mercury swell tank driven by ocean.wasm."
              }
              onPointerDown={onPointer}
              onKeyDown={onKey}
              hidden={showStaticPoster}
            >
              <canvas ref={canvasRef} className="ws-canvas" data-canvas aria-hidden="true" />
            </div>
            {showStaticPoster ? <Poster reason={posterReason} /> : null}
          </div>

          {simMode === "ripple" ? (
            <div className="ws-tank-bar">
              <button
                type="button"
                className="ws-btn"
                data-drop
                onClick={() => drop(0.5, 0.5)}
                disabled={!live || mode === "loading"}
              >
                Drop pulse
              </button>
              <span className="ws-status mono" data-status aria-live="polite">
                {mode === "reduced" || mode === "nogpu" ? "Static" : rippleStatus}
              </span>
              <span className="ws-hint">
                Click or tap the tank, or use Drop pulse. Ripples reflect off the walls and settle within 6 seconds.
              </span>
            </div>
          ) : (
            <>
              <div className="ws-tank-bar">
                <button
                  type="button"
                  className="ws-btn"
                  data-swell-play
                  onClick={toggleSwellPlay}
                  disabled={mode !== "live" || swellStatus !== "ready"}
                >
                  {mode === "reduced"
                    ? "Paused for reduced motion"
                    : engineState?.swellPlaying
                      ? "Pause"
                      : "Play 10s swell"}
                </button>
                <span className="ws-status mono" data-status aria-live="polite">
                  {swellBadge}
                </span>
                <div className="ws-scrub">
                  <label htmlFor={scrubId} className="ws-scrub-label mono">
                    Time
                  </label>
                  <input
                    id={scrubId}
                    type="range"
                    min={0}
                    max={10}
                    step={0.1}
                    value={Number((swellTimeMs / 1000).toFixed(1))}
                    onChange={(e) => onScrub(Number(e.target.value))}
                    disabled={mode !== "live" || swellStatus !== "ready"}
                    className="ws-scrub-input"
                    data-swell-scrub
                  />
                  <output htmlFor={scrubId} className="ws-scrub-val mono" data-swell-time>
                    {(swellTimeMs / 1000).toFixed(1)}s
                  </output>
                </div>
              </div>

              <div className="ws-verify-strip" data-verify-strip>
                <span className="ws-verify-text mono" data-verify-text>
                  ocean.wasm · {OCEAN_WASM_BYTES.toLocaleString("en-US")} B · Apache-2.0 ·{" "}
                  {swellStatus === "refused"
                    ? "SHA-256 mismatch · instantiation refused"
                    : swellStatus === "ready"
                      ? `SHA-256 verified · step_frame ${swellStepMs !== null ? swellStepMs.toFixed(1) : "—"} ms`
                      : "verifying SHA-256…"}
                </span>
                <button
                  type="button"
                  className="ws-chip-btn mono"
                  data-hash-drift
                  aria-pressed={simulateDrift}
                  onClick={toggleHashDrift}
                >
                  {simulateDrift ? "Reset hash drift" : "Simulate hash drift"}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="ws-controls" data-controls>
          {KNOBS.map((k, i) => {
            const id = uid + "-" + k.key;
            return (
              <div key={k.key} className="ws-knob" data-knob-cell={k.key}>
                <Knob
                  id={id}
                  spec={k.spec}
                  value={params[k.key]}
                  onChange={(v) => setParams((p) => ({ ...p, [k.key]: v }))}
                  tone={i % 2 === 0 ? "chrome" : "obsidian"}
                  size={56}
                />
                <label htmlFor={id} className="ws-knob-label">
                  {k.spec.label}
                </label>
                <output className="mono ws-knob-value" data-knob-value={k.key}>
                  {params[k.key].toFixed(2)}
                </output>
                <span className="ws-knob-hint">{k.hint}</span>
              </div>
            );
          })}
        </div>
      </div>

      <section className="ws-notes" aria-labelledby="ws-notes-h">
        <h2 id="ws-notes-h" className="ws-h2">
          Preview notes
        </h2>
        <ul>
          <li data-fps-note>
            Real-GPU frame rate is unmeasured: this was tested on software rendering on the build box and needs a check on a real GPU.
          </li>
          <li>
            Zero idle motion: Ripple starts still and settles within 6 seconds; Swell lazy-fetches ocean.wasm only when selected, opens
            paused on t = 3.5s, and Play 10s swell stops cleanly on completion, Pause, tab hide, or offscreen scroll.
          </li>
          <li>
            Attribution: Swell vendors examples/ocean-wasm/ocean.wasm (5,970 B, v128 SIMD, SHA-256 verified fail-closed before
            instantiation) from vercel-labs/zerolang v0.14.0 under the Apache-2.0 license (see public/lab/ocean.wasm.LICENSE.txt).
          </li>
          <li>Zero new npm dependencies. ChromeField untouched. Preview only — not linked from the lab navigation.</li>
        </ul>
      </section>
    </div>
  );
}
