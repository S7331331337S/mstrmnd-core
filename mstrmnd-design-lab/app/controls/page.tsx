"use client";

import { useMemo, useState } from "react";
import { ChromeButton } from "@/design-layer";
import { ControlPanel, useControlValues } from "@/app/_components/controls";
import { ShaderCanvas } from "@/app/_components/shader/shader-canvas";
import { controlsSchema, describeValues, type ControlSpec } from "@/lib/controls";

const GLSL = `void main() {
  vec2 p = (v_uv - 0.5) * u_scale;
  p.x *= u_resolution.x / u_resolution.y;
  float t = u_time * u_speed;
  for (int i = 0; i < 4; i++) {
    float f = float(i) + 1.0;
    p += u_warp * vec2(sin(p.y * f + t), cos(p.x * f - t)) / f;
  }
  float v = 0.5 + 0.5 * sin(p.x + p.y + t);
  vec3 chrome = vec3(0.62, 0.64, 0.68) + vec3(0.32, 0.30, 0.26) * v;
  float rim = pow(v, 6.0) * u_glow;
  fragColor = vec4(chrome * (0.25 + 0.75 * v) + vec3(rim), 1.0);
}`;

const WGSL = `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = (uv - 0.5) * u.scale;
  p.x = p.x * u.resolution.x / u.resolution.y;
  let t = u.time * u.speed;
  for (var i = 0; i < 4; i = i + 1) {
    let f = f32(i) + 1.0;
    p = p + u.warp * vec2f(sin(p.y * f + t), cos(p.x * f - t)) / f;
  }
  let v = 0.5 + 0.5 * sin(p.x + p.y + t);
  let chrome = vec3f(0.62, 0.64, 0.68) + vec3f(0.32, 0.30, 0.26) * v;
  let rim = pow(v, 6.0) * u.glow;
  return vec4f(chrome * (0.25 + 0.75 * v) + vec3f(rim), 1.0);
}`;

const SHADER_PARAMS = [
  { key: "speed", label: "Speed", min: 0, max: 3, step: 0.05, value: 0.6 },
  { key: "scale", label: "Scale", min: 1, max: 12, step: 0.1, value: 4.5 },
  { key: "warp", label: "Warp", min: 0, max: 2, step: 0.05, value: 0.9 },
  { key: "glow", label: "Glow", min: 0, max: 1, step: 0.01, value: 0.35 },
];

const SHADER_CONTROLS: ControlSpec[] = SHADER_PARAMS.map((p) => ({ type: "number" as const, ...p }));

const MODEL_CONTROLS: ControlSpec[] = [
  {
    type: "select",
    key: "reasoning",
    label: "Reasoning",
    hint: "How long the model thinks before answering.",
    options: ["low", "medium", "high", "xhigh"].map((v) => ({ value: v, label: v })),
    value: "medium",
  },
  { type: "number", key: "temperature", label: "Temperature", min: 0, max: 2, step: 0.05, value: 1 },
  { type: "number", key: "max_output", label: "Max output", min: 256, max: 65536, step: 256, value: 65536, unit: " tok" },
  { type: "number", key: "top_p", label: "Top-p", min: 0, max: 1, step: 0.01, value: 1 },
];

const SCENARIO: ControlSpec[] = [
  { type: "number", key: "close_rate", label: "Close rate", min: 5, max: 60, step: 1, value: 28, unit: "%" },
  { type: "select", key: "horizon", label: "Horizon", options: [{ value: "4w", label: "4w" }, { value: "8w", label: "8w" }, { value: "12w", label: "12w" }], value: "8w" },
  { type: "toggle", key: "include_stalled", label: "Include stalled leads", value: false },
  { type: "color", key: "accent", label: "Chart accent", value: "#d8d8d8" },
];

export default function ControlsPage() {
  const shader = useControlValues(SHADER_CONTROLS);
  const model = useControlValues(MODEL_CONTROLS);
  const scenario = useControlValues(SCENARIO);
  const [sent, setSent] = useState<string | null>(null);
  const shaderValues = useMemo(
    () => Object.fromEntries(Object.entries(shader.values).map(([k, v]) => [k, Number(v)])),
    [shader.values],
  );
  const valid = controlsSchema.safeParse(SCENARIO).success;

  return (
    <main className="mx-auto max-w-6xl px-5 py-10">
      <p className="mono text-[11px] uppercase tracking-[0.22em] text-muted-strong">Control panel</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight">Knobs for anything tunable</h1>
      <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
        One reusable <span className="mono text-muted-strong">ControlPanel</span> built on the UI SDK Slider and Switch plus the prism color picker.
        The agent declares controls ({valid ? "validated by the same zod schema as core" : "schema error"}); the panel snaps to step, clamps to range and
        keeps defaults one click away. Shader values stream to the sandboxed iframe with no recompile.
      </p>

      <section className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="prism-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-[13px] text-foreground">Liquid chrome · live knobs</span>
            <span className="label">show_shader params</span>
          </div>
          <ShaderCanvas wgsl={WGSL} glsl={GLSL} uniforms={{ time: true, resolution: true }} params={SHADER_PARAMS} values={shaderValues} aspect="16:9" label="Liquid chrome" paused={false} />
        </div>
        <ControlPanel title="Parameters" controls={SHADER_CONTROLS} values={shader.values} onChange={shader.set} onReset={shader.reset} />
      </section>

      <section className="mt-10 grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <ControlPanel
          title="Hardware variant"
          variant="hardware"
          controls={SHADER_CONTROLS}
          values={shader.values}
          onChange={shader.set}
          onReset={shader.reset}
        />
        <div>
          <h2 className="text-[15px] font-medium">Hardware knobs</h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-muted">
            <span className="mono text-muted-strong">variant=&quot;hardware&quot;</span> swaps sliders for polished-chrome and obsidian rotary knobs in recessed wells,
            with a mint-to-chrome conic ring (last stop equals the first) that spins on a CSS --angle while focused or turning. Drag around the dial in a circle (Shift for fine), scroll the wheel while focused, or use the arrow keys, Page Up/Down,
            Home and End. Turns click onto detents at both ends and at the default; double-click restores it. It drives the same shader as the sliders above, and motion
            is dropped for prefers-reduced-motion. Toggles, choices and colors keep their normal controls.
          </p>
        </div>
      </section>

      <section className="mt-10 grid gap-5 md:grid-cols-2">
        <div>
          <h2 className="text-[15px] font-medium">Model settings</h2>
          <p className="mb-3 mt-1 text-[13px] text-muted">The chat settings panel: reasoning level, sampling and output cap, shown only when the model supports them.</p>
          <ControlPanel title="Gemini 4 Neon settings" controls={MODEL_CONTROLS} values={model.values} onChange={model.set} onReset={model.reset} />
        </div>
        <div>
          <h2 className="text-[15px] font-medium">Generic show_controls card</h2>
          <p className="mb-3 mt-1 text-[13px] text-muted">Any tool can declare tunables; the values go back to the agent as a message.</p>
          <ControlPanel
            title="Scenario: Friday board update"
            controls={SCENARIO}
            values={scenario.values}
            onChange={scenario.set}
            onReset={scenario.reset}
            footer={
              <div className="p-3">
              <ChromeButton type="button" onClick={() => setSent(describeValues(SCENARIO, scenario.values))}>
                Rebuild forecast
              </ChromeButton>
              </div>
            }
          />
          {sent && <p className="mono mt-3 break-words text-[12px] text-muted-strong" role="status">Control values: {sent}</p>}
        </div>
      </section>
    </main>
  );
}
