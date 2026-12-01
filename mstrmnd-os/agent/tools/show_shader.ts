import { defineTool } from "eve/tools";
import { GLSL_TEMPLATE, WGSL_TEMPLATE, shaderSchema } from "../../lib/shader/spec";

/**
 * Generative UI: draws a GPU fragment shader in the chat. The client runs it
 * in a sandboxed iframe (no network, no cookies, no access to the app) and
 * shows compile errors back to the person with a one-click "send to Maestro".
 */
export default defineTool({
  description: [
    "Render a live GPU fragment shader (generative art, gradients, noise, SDF/raymarch scenes, small visual demos) as a card in the chat. You write ONLY the fragment shader; the host supplies the vertex stage, canvas, animation loop and uniforms.",
    "Provide `wgsl` (WebGPU), `glsl` (WebGL2 fallback) or both with the same picture. WebGPU is used when the browser has it, otherwise the GLSL is. Prefer sending both.",
    "Shared conventions: `uv` runs (0,0) bottom-left to (1,1) top-right. Uniforms: time (seconds), resolution (pixels), mouse (0..1, y up; only moves if uniforms.mouse is true). Set uniforms.time=false for a static image.",
    "WGSL: define `@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f`. Read uniforms as `u.time`, `u.resolution` (vec2f), `u.mouse` (vec2f). Do NOT declare a vertex stage or any @group(0) @binding(0).",
    "GLSL (ES 3.00): write only the body after the host prelude: define `void main()` and write `fragColor` (vec4). Available: `in vec2 v_uv`, `uniform float u_time`, `uniform vec2 u_resolution`, `uniform vec2 u_mouse`. No `#version`, no `precision`.",
    "Optional live knobs: declare up to 8 `params` ({ key, label, min, max, step?, value }) and the person gets sliders under the picture that change the shader instantly without recompiling. Read them as `u.<key>` in WGSL (f32) and `u_<key>` in GLSL (float); keys are lowercase (a-z, 0-9, _) and can't be time/resolution/mouse. Use them for the choices that define the look (speed, scale, warp, hue). Example: params [{key:\"speed\",label:\"Speed\",min:0,max:3,step:0.05,value:1}] then `u.time * u.speed`. The person can send their final values back to you.",
    "Keep it cheap: it runs at up to 30 fps on the person's GPU, capped DPR, paused off-screen. Avoid loops over ~64 iterations. If the card shows a compile error, the person can send it back to you; fix it and call show_shader again.",
    "Minimal working WGSL:\n" + WGSL_TEMPLATE,
    "Minimal working GLSL:\n" + GLSL_TEMPLATE,
    "The person sees the rendered card, so don't paste the code in prose; add a one-line takeaway. For reference on WebGPU/WGSL APIs use `vgpu_docs` / `vgpu_examples` (single keywords like `shader` or `gradient` work best, or pass match: any), but remember this tool takes a bare fragment shader, not vgpu TypeScript.",
  ].join("\n\n"),
  inputSchema: shaderSchema,
  async execute(spec) {
    return { ui: "show_shader", rendered: true, spec };
  },
});
