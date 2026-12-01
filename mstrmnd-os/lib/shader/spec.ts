/**
 * Shader card: contract shared by the `show_shader` agent tool, the sandboxed
 * runtime (`doc.ts`) and any other surface that wants the same uniforms.
 *
 * The agent supplies ONLY a fragment shader (WGSL for WebGPU, GLSL ES 3.00 for
 * WebGL2) plus a few flags. The host owns everything else: the vertex stage,
 * the uniform block, the loop, the canvas and the sandbox. The code runs on the
 * GPU inside an opaque-origin iframe (see `doc.ts`); it is never evaluated as
 * JavaScript.
 *
 * Shared conventions (identical in both languages):
 *   uv          (0,0) bottom-left → (1,1) top-right, y up
 *   time        seconds since start (0 when `uniforms.time` is false)
 *   resolution  canvas size in device pixels
 *   mouse       pointer in 0..1 over the canvas, y up (0.5,0.5 until it moves)
 */
import { z } from "zod";

export const SHADER_LIMITS = { code: 8000, minCode: 20 } as const;

export const ASPECTS = {
  "1:1": 1,
  "4:3": 4 / 3,
  "16:9": 16 / 9,
  "21:9": 21 / 9,
  "3:4": 3 / 4,
} as const;
export type ShaderAspect = keyof typeof ASPECTS;

const code = z.string().trim().min(SHADER_LIMITS.minCode).max(SHADER_LIMITS.code);

export const shaderUniformsSchema = z.object({
  time: z.boolean().optional(),
  resolution: z.boolean().optional(),
  mouse: z.boolean().optional(),
});

export const shaderSchema = z
  .object({
    title: z.string().trim().max(120).optional(),
    caption: z.string().trim().max(300).optional(),
    wgsl: code.optional(),
    glsl: code.optional(),
    uniforms: shaderUniformsSchema.optional(),
    aspect: z.enum(["1:1", "4:3", "16:9", "21:9", "3:4"]).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.wgsl && !v.glsl) {
      ctx.addIssue({ code: "custom", message: "Provide `wgsl`, `glsl` or both (WGSL is used on WebGPU, GLSL on WebGL2)." });
    }
    if (v.wgsl && !/@fragment[\s\S]*fn\s+fs_main\s*\(/.test(v.wgsl)) {
      ctx.addIssue({ code: "custom", path: ["wgsl"], message: "`wgsl` must define `@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f`." });
    }
    if (v.wgsl && /@vertex|@group\s*\(\s*0\s*\)\s*@binding\s*\(\s*0\s*\)/.test(v.wgsl)) {
      ctx.addIssue({ code: "custom", path: ["wgsl"], message: "Don't declare a vertex stage or `@group(0) @binding(0)`; the host provides `vs_main` and the `u` uniform block." });
    }
    if (v.glsl && /#\s*version/.test(v.glsl)) {
      ctx.addIssue({ code: "custom", path: ["glsl"], message: "Omit `#version` and `precision`; the host prepends them (GLSL ES 3.00)." });
    }
    if (v.glsl && !/void\s+main\s*\(/.test(v.glsl)) {
      ctx.addIssue({ code: "custom", path: ["glsl"], message: "`glsl` must define `void main()` and write `fragColor`." });
    }
  });

export type ShaderSpec = z.infer<typeof shaderSchema>;

export interface ResolvedUniforms {
  time: boolean;
  resolution: boolean;
  mouse: boolean;
}

/** time + resolution are on by default; the pointer is opt-in. */
export function resolveUniforms(u?: ShaderSpec["uniforms"]): ResolvedUniforms {
  return { time: u?.time ?? true, resolution: u?.resolution ?? true, mouse: u?.mouse ?? false };
}

export function aspectRatio(a?: ShaderAspect): number {
  return ASPECTS[a ?? "16:9"];
}

/* --------------------------------------------------------------- preludes */

/** Prepended to the agent's WGSL. Error lines are reported relative to the agent's code. */
export const WGSL_PRELUDE = `struct Uniforms {
  time: f32,
  resolution: vec2f,
  mouse: vec2f,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
struct VsOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};
@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> VsOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VsOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = p[i] * 0.5 + vec2f(0.5);
  return o;
}
`;

/** Prepended to the agent's GLSL. */
export const GLSL_PRELUDE = `#version 300 es
precision highp float;
uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_mouse;
in vec2 v_uv;
out vec4 fragColor;
`;

export const GLSL_VERTEX = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const lineCount = (s: string): number => s.split("\n").length - 1;
export const WGSL_PRELUDE_LINES = lineCount(WGSL_PRELUDE);
export const GLSL_PRELUDE_LINES = lineCount(GLSL_PRELUDE);

/* -------------------------------------------------------------- templates */

/** Minimal working shaders (same picture in both languages): platinum rings on obsidian. */
export const WGSL_TEMPLATE = `@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = uv * 2.0 - 1.0;
  p.x = p.x * u.resolution.x / u.resolution.y;
  let d = length(p);
  let ring = 0.5 + 0.5 * sin(10.0 * d - 2.0 * u.time);
  let col = vec3f(0.91, 0.89, 0.82) * ring * (1.0 - 0.5 * d);
  return vec4f(col, 1.0);
}`;

export const GLSL_TEMPLATE = `void main() {
  vec2 p = v_uv * 2.0 - 1.0;
  p.x *= u_resolution.x / u_resolution.y;
  float d = length(p);
  float ring = 0.5 + 0.5 * sin(10.0 * d - 2.0 * u_time);
  vec3 col = vec3(0.91, 0.89, 0.82) * ring * (1.0 - 0.5 * d);
  fragColor = vec4(col, 1.0);
}`;

/** Cap constants the runtime enforces. */
export const SHADER_RUNTIME = { maxDpr: 2, maxFps: 30, maxSide: 2048, staticTime: 1 } as const;

/** Messages the iframe posts to the host. Validated by `parseShaderMessage`. */
export type ShaderMessage =
  | { type: "ready"; backend: "webgpu" | "webgl2" }
  | { type: "error"; backend: "webgpu" | "webgl2" | "none"; kind: "compile" | "unsupported" | "runtime"; errors: Array<{ line: number | null; message: string }> };

const MAX_ERRORS = 8;
const MAX_MSG = 600;

/** Strictly validates an untrusted message from the iframe; anything else is dropped. */
export function parseShaderMessage(data: unknown, id: string): ShaderMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.source !== "mstrmnd-shader" || d.id !== id) return null;
  if (d.type === "ready") {
    return d.backend === "webgpu" || d.backend === "webgl2" ? { type: "ready", backend: d.backend } : null;
  }
  if (d.type === "error") {
    const backend = d.backend === "webgpu" || d.backend === "webgl2" || d.backend === "none" ? d.backend : "none";
    const kind = d.kind === "compile" || d.kind === "unsupported" || d.kind === "runtime" ? d.kind : "runtime";
    const raw = Array.isArray(d.errors) ? d.errors.slice(0, MAX_ERRORS) : [];
    const errors = raw.flatMap((e) => {
      if (typeof e !== "object" || e === null) return [];
      const r = e as Record<string, unknown>;
      if (typeof r.message !== "string") return [];
      const line = typeof r.line === "number" && Number.isFinite(r.line) && r.line > 0 ? Math.floor(r.line) : null;
      return [{ line, message: r.message.slice(0, MAX_MSG) }];
    });
    return { type: "error", backend, kind, errors: errors.length ? errors : [{ line: null, message: "The shader failed to run." }] };
  }
  return null;
}
