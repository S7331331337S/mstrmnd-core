export const OPENTYPE_MAX_CHARS = 8192;
export const OPENTYPE_MAX_ROWS = 160;
export const OPENTYPE_MAX_LINE_LENGTH = 252;

export type LimitViolationKind = "chars" | "rows" | "lineLength";

export interface OpenTypeLimitViolation {
  kind: LimitViolationKind;
  actual: number;
  limit: number;
  lineNumber?: number;
}

export interface OpenTypeLimitReport {
  ok: boolean;
  chars: number;
  rows: number;
  maxLineLength: number;
  longestLineNumber: number;
  violations: OpenTypeLimitViolation[];
  reason: string | null;
}

/**
 * Pure-TS fail-closed OpenType shaping guard for GeistMonoHighlight.woff2.
 * Normalizes CRLF/CR line endings before measuring rows and per-line columns
 * so Windows-style newlines never produce off-by-one line widths.
 */
export function checkOpenTypeLimits(text: string): OpenTypeLimitReport {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const chars = normalized.length;

  if (chars === 0) {
    return {
      ok: true,
      chars: 0,
      rows: 0,
      maxLineLength: 0,
      longestLineNumber: 0,
      violations: [],
      reason: null,
    };
  }

  const lines = normalized.split("\n");
  const rows = lines.length;
  let maxLineLength = 0;
  let longestLineNumber = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const len = lines[i].length;
    if (len > maxLineLength) {
      maxLineLength = len;
      longestLineNumber = i + 1;
    }
  }

  const violations: OpenTypeLimitViolation[] = [];
  if (chars > OPENTYPE_MAX_CHARS) {
    violations.push({
      kind: "chars",
      actual: chars,
      limit: OPENTYPE_MAX_CHARS,
    });
  }
  if (rows > OPENTYPE_MAX_ROWS) {
    violations.push({
      kind: "rows",
      actual: rows,
      limit: OPENTYPE_MAX_ROWS,
    });
  }
  if (maxLineLength > OPENTYPE_MAX_LINE_LENGTH) {
    violations.push({
      kind: "lineLength",
      actual: maxLineLength,
      limit: OPENTYPE_MAX_LINE_LENGTH,
      lineNumber: longestLineNumber,
    });
  }

  const reason =
    violations.length === 0
      ? null
      : violations
          .map((v) => {
            if (v.kind === "chars") {
              return `${v.actual.toLocaleString("en-US")} / ${v.limit.toLocaleString("en-US")} chars`;
            }
            if (v.kind === "rows") {
              return `${v.actual} / ${v.limit} rows`;
            }
            return `line ${v.lineNumber}: ${v.actual} / ${v.limit} cols`;
          })
          .join(" · ");

  return {
    ok: violations.length === 0,
    chars,
    rows,
    maxLineLength,
    longestLineNumber,
    violations,
    reason,
  };
}

export interface MonoHighlightPreset {
  id: "agent-trace" | "ai-sdk-route" | "mercury-wgsl" | "policy-rule";
  label: string;
  shortLabel: string;
  language: string;
  summary: string;
  code: string;
}

export const MONO_HIGHLIGHT_PRESETS: readonly MonoHighlightPreset[] = [
  {
    id: "agent-trace",
    label: "Agent Trace (JSON)",
    shortLabel: "Agent Trace",
    language: "JSON",
    summary: "Governed authorizeTool + verify-gate execution receipt.",
    code: `{
  // Governed execution receipt — zero client JS tokenizer
  "traceId": "trc_01JFK9MSTRMND84Q",
  "actor": "core.agent.tinkerer",
  "gate": "authorizeTool",
  "decision": "allow",
  "verifyGate": {
    "artifact": "public/lab/ocean.wasm",
    "sha256": "bf02317cc727f54187ed5a7d12dbf89b702c776b1e03a06856055dc29bdda48e",
    "bytes": 5970,
    "loopCertifier": "pass",
    "memoryGrowGuard": "sealed",
    "exceptionsLedger": "pinned"
  },
  "metrics": {
    "ttfms": 3.41,
    "highlighterBytes": 0,
    "tokenDomNodes": 0
  },
  "approved": true,
  "timestamp": "2026-12-21T17:04:12Z"
}`,
  },
  {
    id: "ai-sdk-route",
    label: "AI SDK Route (TS)",
    shortLabel: "AI SDK Route",
    language: "TypeScript",
    summary: "Next.js App Router streamText handler over OIDC AI Gateway.",
    code: `// app/api/agent/trace/route.ts — Next.js App Router + AI Gateway
import { streamText } from "ai";
import { authorizeTool } from "@/lib/governance/policy-gate";

export async function POST(req: Request): Promise<Response> {
  const { prompt, workspaceId } = await req.json();
  const verdict = await authorizeTool({
    action: "trace.inspect",
    workspaceId,
    failClosed: true,
  });

  if (!verdict.allowed) {
    return Response.json({ error: verdict.reason }, { status: 403 });
  }

  const result = streamText({
    model: "anthropic/claude-sonnet-4.5",
    maxOutputTokens: 1024,
    temperature: 0.2,
    prompt,
  });

  return result.toUIMessageStreamResponse();
}`,
  },
  {
    id: "mercury-wgsl",
    label: "Mercury Shader (WGSL)",
    shortLabel: "Mercury WGSL",
    language: "WGSL",
    summary: "Obsidian liquid-mercury Fresnel + specular fragment kernel.",
    code: `// Liquid-mercury surface kernel — monochrome default, fringe = 0.00
struct Uniforms {
  resolution: vec2f,
  time: f32,
  damping: f32,
  specular: f32,
  fringe: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = normalize(vec3f(sin(uv.x * 9.0 + u.time) * 0.14, cos(uv.y * 7.0) * 0.14, 1.0));
  let viewDir = vec3f(0.0, 0.0, 1.0);
  let fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 4.0);
  let spec = pow(max(dot(n, normalize(vec3f(0.35, 0.55, 0.76))), 0.0), 48.0) * u.specular;
  let base = vec3f(0.055) + vec3f(0.78) * (fresnel * 0.65 + spec);
  let chroma = vec3f(u.fringe * 0.08, 0.0, -u.fringe * 0.08) * fresnel;
  return vec4f(clamp(base + chroma, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  },
  {
    id: "policy-rule",
    label: "Policy Rule (JSON)",
    shortLabel: "Policy Rule",
    language: "JSON",
    summary: "Board Policy Gate allow / ask / deny rule manifest.",
    code: `{
  // MSTRMND Board Policy Gate — fail-closed default
  "schemaVersion": "2026-12-01",
  "defaultEffect": "deny",
  "rules": [
    {
      "id": "labs.preview.deploy",
      "effect": "allow",
      "scope": ["mstrmnd-design-lab:preview"],
      "conditions": { "target": "preview-only", "maxSpendUsd": 0 }
    },
    {
      "id": "core.repo.write",
      "effect": "deny",
      "scope": ["S7331331337S/mstrmnd-core:*"],
      "reason": "Core pause active — preview-only files deployment"
    },
    {
      "id": "external.publish",
      "effect": "ask",
      "approvers": ["Steele B"],
      "ttlSeconds": 900
    }
  ]
}`,
  },
] as const;

export const FALLBACK_OVERFLOW_MARKER = "// [limit-test] ";

/**
 * Appends a single deterministic >252-column receipt line to any text
 * without modifying or truncating the existing content.
 */
export function createLimitFallbackFixture(baseText: string): string {
  const payload = "sha256_attestation_payload=".padEnd(268, "0123456789abcdef");
  const overflowLine = `${FALLBACK_OVERFLOW_MARKER}${payload}`;
  return baseText.length === 0 ? overflowLine : `${baseText}\n${overflowLine}`;
}
