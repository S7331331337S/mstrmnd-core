"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRenderSettings } from "@/components/workspace/render-settings";
import { buildShaderDoc, type ShaderCommand } from "@/lib/shader/doc";
import { aspectRatio, parseShaderMessage, resolveUniforms, type ShaderAspect, type ShaderMessage, type ShaderSpec } from "@/lib/shader/spec";

export type ShaderStatus =
  | { state: "loading" }
  | { state: "ready"; backend: "webgpu" | "webgl2" }
  | { state: "error"; error: Extract<ShaderMessage, { type: "error" }> };

/**
 * Runs agent-supplied shader code inside a sandboxed iframe (opaque origin,
 * scripts only, strict CSP: see lib/shader/doc.ts). Reusable by any surface:
 * give it WGSL and/or GLSL, a `paused` flag, and listen to `onStatus`.
 *
 * It owns the visibility gating: the shader only animates while the frame is
 * on screen, the tab is visible, and `paused` is false.
 */
export function ShaderCanvas({
  wgsl,
  glsl,
  uniforms,
  params,
  values,
  aspect,
  paused,
  onStatus,
  label,
  className = "",
  fill = false,
}: {
  wgsl?: string;
  glsl?: string;
  uniforms?: ShaderSpec["uniforms"];
  /** Declared tunables; changing only `values` never recompiles the shader. */
  params?: ShaderSpec["params"];
  /** Live values for `params`, pushed to the iframe as they change. */
  values?: Record<string, number>;
  aspect?: ShaderAspect;
  paused: boolean;
  onStatus?: (s: ShaderStatus) => void;
  label: string;
  className?: string;
  /** Skip the fixed aspect box and fill the parent (used by the chrome hero). */
  fill?: boolean;
}) {
  const { fps, dpr, paused: workspacePaused, report, clear } = useRenderSettings();
  const nonce = useId().replace(/[^a-zA-Z0-9]/g, "");
  const frame = useRef<HTMLIFrameElement>(null);
  const [inView, setInView] = useState(true);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const onStatusRef = useRef(onStatus);
  useEffect(() => {
    onStatusRef.current = onStatus;
  });

  // The doc embeds the page origin, so it exists only on the client (null during SSR).
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => null,
  );

  const uniformKey = JSON.stringify(resolveUniforms(uniforms));
  const paramsKey = JSON.stringify(params ?? []);
  const doc = useMemo(
    () =>
      origin
        ? buildShaderDoc({ wgsl, glsl, uniforms: JSON.parse(uniformKey), params: JSON.parse(paramsKey), id: nonce, parentOrigin: origin })
        : null,
    [origin, wgsl, glsl, uniformKey, paramsKey, nonce],
  );

  // Listen only to this iframe, with this nonce, and validate the payload.
  useEffect(() => {
    if (!doc) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = parseShaderMessage(e.data, nonce);
      if (!msg) return;
      if (msg.type === "ready") {
        setReadyFor(doc);
        onStatusRef.current?.({ state: "ready", backend: msg.backend });
      } else if (msg.type === "stats") {
        report({ ...msg, id: nonce, label });
      } else {
        clear(nonce);
        onStatusRef.current?.({ state: "error", error: msg });
      }
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); clear(nonce); };
  }, [doc, nonce, report, clear, label]);

  // Pause when scrolled off-screen.
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [doc]);

  const ready = doc !== null && readyFor === doc;
  const run = ready && inView && !paused && !workspacePaused;
  useEffect(() => {
    if (!ready) return;
    const cmd: ShaderCommand = { source: "mstrmnd-shader-host", id: nonce, cmd: "settings", fps, dpr };
    frame.current?.contentWindow?.postMessage(cmd, "*");
  }, [ready, nonce, fps, dpr]);
  useEffect(() => {
    const win = frame.current?.contentWindow;
    if (!win || !ready) return;
    const cmd: ShaderCommand = { source: "mstrmnd-shader-host", id: nonce, cmd: "run", value: run };
    if (!run) clear(nonce);
    win.postMessage(cmd, "*"); // iframe origin is opaque; the message carries no secrets
  }, [run, ready, nonce, clear]);

  const valuesKey = JSON.stringify(values ?? {});
  useEffect(() => {
    const win = frame.current?.contentWindow;
    if (!win || !ready || paramsKey === "[]") return;
    const cmd: ShaderCommand = { source: "mstrmnd-shader-host", id: nonce, cmd: "params", values: JSON.parse(valuesKey) };
    win.postMessage(cmd, "*");
  }, [valuesKey, ready, nonce, paramsKey]);

  return (
    <div className={`relative overflow-hidden bg-[#050505] ${fill ? "h-full w-full" : "w-full"} ${className}`} style={fill ? undefined : { aspectRatio: aspectRatio(aspect) }}>
      {doc && (
        <iframe
          ref={frame}
          title={label}
          srcDoc={doc}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full border-0"
        />
      )}
    </div>
  );
}
