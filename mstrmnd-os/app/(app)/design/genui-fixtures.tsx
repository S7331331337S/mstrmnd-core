import type { EveMessage } from "eve/react";

/** Tiny generated PNG (a bar sketch) so the sent-image thumbnail renders offline. */
const SKETCH = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAACWCAIAAABvmpKCAAABi0lEQVR42u3cwQmDMBiAUZVOEJyip1IcwSk8S4cqnp2iI0jpyXlcQIjFiNW+dxYP4eMnkJA8hDKDsygsAYIGQYOgQdAIGgQNggZBg6ARNAgaBA2ChoiLJfgf4+eV6lfXW21Cg6BB0AgaBA2CBkGDoBE0CBoEDYIGQSNoEDQIGgQNgkbQIGgQNAgaBI2g4Sg8NLOzR9uk+tWz662nCY2gQdAgaBA0ggZBg6BB0LCQk0I2sdcJqAmNLQcIGgQNgkbQIGgQNAgaBI2gQdAgaBA0xBzm+qgHWTChETQIGgQNggZBI2gQNAgaBA2CRtAgaBA0pOD10RmuqprQIGgQNAgaQYOgQdAgaBA0ggZBg6BB0CBozmvV9VHXLDGhQdAgaAQNggZBg6BB0AgaBA2CBkGDoBE0CBoEDYIGQSNoEDQIGgQNgkbQIGgQNAgaBI2gQdAgaBA0ggZBg6BB0CBoBA2CBkHDVvIQyuhHVXW3UvyCYXgnCBpsOUDQIGgQNIIGQYOgQdAgaAQNggZBw7cmIj0W3h9k8l0AAAAASUVORK5CYII=";

const tool = (callId: string, name: string, label: string, spec: unknown, state = "completed") => ({
  type: "tool",
  callId,
  stepIndex: 0,
  kind: "tool",
  name,
  label,
  state,
  input: spec,
  output: state === "completed" ? { ui: name, rendered: true, spec } : undefined,
});

/** A conversation exercising attachments and every generative-UI component. */
export function genUiMessages(): EveMessage[] {
  return [
    {
      id: "g1",
      role: "user",
      metadata: { status: "complete", turnId: "t1" },
      parts: [
        { type: "file", mediaType: "image/png", filename: "q3-pipeline-sketch.png", url: SKETCH, size: 604 },
        { type: "file", mediaType: "text/csv", filename: "founder-leads.csv", size: 18240 },
        { type: "file", mediaType: "application/pdf", filename: "board-update-nov.pdf", size: 1288000 },
        { type: "text", text: "Here's my pipeline sketch, the lead list and last month's board update. Where do we stand, and what's the plan for Friday?" },
      ],
    },
    {
      id: "g2",
      role: "assistant",
      metadata: { status: "complete", turnId: "t1" },
      parts: [
        { type: "tool", callId: "rf", stepIndex: 0, kind: "tool", name: "read_file", label: "Read founder-leads.csv", state: "completed", input: { path: "/workspace/.eve/attachments/9f2c/founder-leads.csv" } },
        { type: "text", state: "done", text: "Read all three. Pipeline is healthy but concentrated: two leads carry most of the value." },
        tool("m", "show_metrics", "Pipeline status", {
          title: "Pipeline · this week",
          metrics: [
            { label: "Qualified leads", value: "9", delta: "+3", trend: "up", status: "good", hint: "vs last week" },
            { label: "Pipeline value", value: "$48.2k", delta: "+12%", trend: "up", status: "good" },
            { label: "Avg. reply time", value: "2.4h", delta: "−0.6h", trend: "down", status: "neutral" },
            { label: "Stalled > 7d", value: "2", delta: "flat", trend: "flat", status: "warn", hint: "need a nudge" },
          ],
        }),
        tool("c", "show_chart", "Weekly pipeline", {
          title: "Pipeline value by week ($k)",
          kind: "bar",
          unit: "k",
          labels: ["Oct 13", "Oct 20", "Oct 27", "Nov 3", "Nov 10", "Nov 17", "Nov 24"],
          series: [
            { name: "Qualified", values: [18, 22, 21, 29, 34, 41, 48.2] },
            { name: "Closed", values: [4, 6, 6, 9, 11, 12, 15] },
          ],
          caption: "Source: founder-leads.csv",
        }),
        tool("t", "show_table", "Top leads", {
          title: "Top leads by fit",
          columns: [
            { key: "company", label: "Company" },
            { key: "stage", label: "Stage" },
            { key: "value", label: "Value", format: "currency" },
            { key: "fit", label: "Fit", format: "percent" },
          ],
          rows: [
            { company: "Northwind Studio", stage: "Proposal", value: 14000, fit: 0.92 },
            { company: "Atlas Goods", stage: "Discovery", value: 9800, fit: 0.86 },
            { company: "Kettle & Co", stage: "Demo booked", value: 7200, fit: 0.81 },
            { company: "Bramble Labs", stage: "Stalled", value: 6400, fit: 0.74 },
            { company: "Orbit Supply", stage: "Discovery", value: 5100, fit: 0.7 },
          ],
          caption: "5 of 9 qualified leads",
        }),
        tool("p", "show_plan", "Friday board update", {
          title: "Plan · Friday board update",
          steps: [
            { title: "Pull pipeline numbers", detail: "From founder-leads.csv and the November update.", status: "done", owner: "Maestro" },
            { title: "Stress-test the forecast", detail: "Critic checks the concentration risk in the top two leads.", status: "doing", owner: "Critic" },
            { title: "Draft the update", detail: "One page: status, risks, asks.", status: "todo", owner: "Maestro" },
            { title: "Send to the board", detail: "Needs your approval before anything goes out.", status: "blocked", owner: "You" },
          ],
        }),
        tool("l", "show_links", "Sources", {
          links: [
            { url: "https://vercel.com/docs/ai-gateway", title: "AI Gateway: model fallbacks", description: "How the alliance routes to a fallback model when the primary is unavailable.", source: "vercel.com" },
            { url: "https://vercel.com/docs/vercel-blob", title: "Vercel Blob", description: "Private storage behind your chat attachments.", source: "vercel.com" },
          ],
        }),
        tool("sh", "show_shader", "Platinum rings", {
          title: "Platinum rings",
          caption: "WGSL on WebGPU, GLSL on WebGL2 · move the pointer",
          aspect: "16:9",
          uniforms: { time: true, resolution: true, mouse: true },
          wgsl: `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = uv * 2.0 - 1.0;
  p.x = p.x * u.resolution.x / u.resolution.y;
  let m = (u.mouse * 2.0 - 1.0) * vec2f(u.resolution.x / u.resolution.y, 1.0);
  let d = length(p - m * 0.5);
  let ring = 0.5 + 0.5 * sin(14.0 * d - 2.0 * u.time);
  let col = vec3f(0.91, 0.89, 0.82) * ring * (1.0 - 0.45 * length(p));
  return vec4f(col, 1.0);
}`,
          glsl: `void main() {
  vec2 p = v_uv * 2.0 - 1.0;
  p.x *= u_resolution.x / u_resolution.y;
  vec2 m = (u_mouse * 2.0 - 1.0) * vec2(u_resolution.x / u_resolution.y, 1.0);
  float d = length(p - m * 0.5);
  float ring = 0.5 + 0.5 * sin(14.0 * d - 2.0 * u_time);
  vec3 col = vec3(0.91, 0.89, 0.82) * ring * (1.0 - 0.45 * length(p));
  fragColor = vec4(col, 1.0);
}`,
        }),
        tool("sp", "show_shader", "Liquid chrome (live knobs)", {
          title: "Liquid chrome · live knobs",
          caption: "Drag the sliders: the shader updates without recompiling",
          aspect: "21:9",
          uniforms: { time: true, resolution: true },
          params: [
            { key: "speed", label: "Speed", min: 0, max: 3, step: 0.05, value: 0.6 },
            { key: "scale", label: "Scale", min: 1, max: 12, step: 0.1, value: 4.5 },
            { key: "warp", label: "Warp", min: 0, max: 2, step: 0.05, value: 0.9 },
            { key: "glow", label: "Glow", min: 0, max: 1, step: 0.01, value: 0.35 },
          ],
          wgsl: `@fragment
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
}`,
          glsl: `void main() {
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
}`,
        }),
        tool("sc", "show_controls", "Scenario knobs", {
          title: "Scenario: Friday board update",
          description: "Tune the assumptions, then send them back and I'll rebuild the forecast.",
          controls: [
            { type: "number", key: "close_rate", label: "Close rate", min: 5, max: 60, step: 1, value: 28, unit: "%" },
            { type: "number", key: "deal_size", label: "Avg. deal size", min: 2, max: 40, step: 0.5, value: 12, unit: "k" },
            { type: "select", key: "horizon", label: "Horizon", options: [{ value: "4w", label: "4w" }, { value: "8w", label: "8w" }, { value: "12w", label: "12w" }], value: "8w" },
            { type: "toggle", key: "include_stalled", label: "Include stalled leads", value: false },
            { type: "color", key: "accent", label: "Chart accent", value: "#d8d8d8" },
          ],
          applyLabel: "Rebuild forecast",
        }),
        tool("sg", "show_shader", "Static gradient (GLSL only)", {
          title: "Static gradient · GLSL only",
          aspect: "21:9",
          uniforms: { time: false },
          glsl: `void main() {
  float v = smoothstep(1.2, 0.2, distance(v_uv, vec2(0.5)));
  fragColor = vec4(vec3(0.91, 0.89, 0.82) * (0.15 + 0.85 * v * v_uv.x), 1.0);
}`,
        }),
        tool("se", "show_shader", "Broken shader", {
          title: "Broken shader (compile error)",
          aspect: "21:9",
          glsl: `void main() {
  vec3 col = vec3(0.9, 0.8, 0.7);
  fragColor = vec4(colr, 1.0);
}`,
          wgsl: `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let col = vec3f(0.9, 0.8, 0.7);
  return vec4f(colr, 1.0);
}`,
        }),
        tool("q", "ask_choices", "Choose the board update format", {
          prompt: "How should I frame Friday's update?",
          options: [
            { id: "growth", label: "Lead with growth", description: "Pipeline up 12%, two big deals close." },
            { id: "risk", label: "Lead with risk", description: "Concentration in the top two leads." },
            { id: "both", label: "Balanced", description: "Status, risks and asks in equal weight." },
          ],
          allowOther: true,
        }),
        tool("s", "show_table", "Loading…", {}, "running"),
      ],
    },
  ] as unknown as EveMessage[];
}
