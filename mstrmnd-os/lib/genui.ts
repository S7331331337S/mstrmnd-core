/**
 * Generative UI: the agent renders a fixed set of Mastermind OS components as
 * tool results. Each component is described by a strict schema shared by the
 * agent tool (validates the model's input) and the client renderer (re-checks
 * the stored output before drawing). The model only ever supplies data:
 * strings, numbers and enums. No HTML, no JS, no remote images, so nothing it
 * writes can execute on our origin. The one exception is `show_shader`: GPU
 * shader source, which only ever runs inside a sandboxed iframe (lib/shader).
 */
import { z } from "zod";
import { shaderSchema, type ShaderSpec } from "./shader/spec";
import { controlsSchema } from "./controls";

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();

export const safeUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), "Only http(s) links are allowed.");

const cell = z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null()]);

export const tableSchema = z.object({
  title: optText(120),
  caption: optText(300),
  columns: z
    .array(
      z.object({
        key: text(60),
        label: text(80),
        align: z.enum(["left", "right"]).optional(),
        format: z.enum(["text", "number", "currency", "percent"]).optional(),
      }),
    )
    .min(1)
    .max(12),
  rows: z.array(z.record(z.string(), cell)).max(200),
});

export const chartSchema = z.object({
  title: optText(120),
  kind: z.enum(["bar", "line"]),
  labels: z.array(text(40)).min(1).max(48),
  series: z
    .array(z.object({ name: text(60), values: z.array(z.number().finite()).min(1).max(48) }))
    .min(1)
    .max(4),
  unit: optText(16),
  caption: optText(300),
});

export const metricsSchema = z.object({
  title: optText(120),
  metrics: z
    .array(
      z.object({
        label: text(60),
        value: text(40),
        delta: optText(24),
        trend: z.enum(["up", "down", "flat"]).optional(),
        status: z.enum(["good", "warn", "bad", "neutral"]).optional(),
        hint: optText(120),
      }),
    )
    .min(1)
    .max(8),
});

export const planSchema = z.object({
  title: optText(120),
  steps: z
    .array(
      z.object({
        title: text(160),
        detail: optText(400),
        status: z.enum(["todo", "doing", "done", "blocked"]).default("todo"),
        owner: optText(40),
      }),
    )
    .min(1)
    .max(20),
});

export const linkSchema = z.object({
  links: z
    .array(
      z.object({
        url: safeUrl,
        title: text(160),
        description: optText(400),
        source: optText(60),
      }),
    )
    .min(1)
    .max(6),
});

export const choicesSchema = z.object({
  prompt: text(300),
  options: z
    .array(z.object({ id: text(40), label: text(80), description: optText(200) }))
    .min(2)
    .max(8),
  allowOther: z.boolean().optional(),
});

/** Tunable knobs the agent declares; the person turns them and can send the values back. */
export const controlsCardSchema = z.object({
  title: optText(120),
  description: optText(300),
  controls: controlsSchema,
  /** Label of the button that sends the values to the agent. */
  applyLabel: optText(40),
});

/**
 * A document artifact the agent created or updated: rendered as a document
 * card in the transcript and listed in the artifacts panel. `artifactId`
 * links the card to the persisted record; `sourcePath` names the real file
 * a code artifact maps to (the panel is the canvas on production code).
 */
export const documentSchema = z.object({
  title: text(200),
  kind: z.enum(["text", "code", "sheet"]),
  content: z.string().max(100_000),
  artifactId: optText(64),
  sourcePath: optText(512),
  version: z.number().int().min(1).optional(),
});

export const GENUI = {
  show_table: tableSchema,
  show_chart: chartSchema,
  show_metrics: metricsSchema,
  show_plan: planSchema,
  show_links: linkSchema,
  show_shader: shaderSchema,
  show_controls: controlsCardSchema,
  show_document: documentSchema,
  ask_choices: choicesSchema,
} as const;

export type GenUiName = keyof typeof GENUI;
export type TableSpec = z.infer<typeof tableSchema>;
export type ChartSpec = z.infer<typeof chartSchema>;
export type MetricsSpec = z.infer<typeof metricsSchema>;
export type PlanSpec = z.infer<typeof planSchema>;
export type LinksSpec = z.infer<typeof linkSchema>;
export type ChoicesSpec = z.infer<typeof choicesSchema>;
export type ControlsCardSpec = z.infer<typeof controlsCardSchema>;
export type DocumentSpec = z.infer<typeof documentSchema>;
export type { ShaderSpec };

export function isGenUi(name: string): name is GenUiName {
  return Object.prototype.hasOwnProperty.call(GENUI, name);
}

/** Tool output wrapper: `{ ui: <name>, spec }`, re-validated before render. */
export function parseGenUi(name: string, output: unknown): { ok: true; spec: unknown } | { ok: false } {
  if (!isGenUi(name)) return { ok: false };
  const raw = output && typeof output === "object" && "spec" in output ? (output as { spec: unknown }).spec : output;
  const r = GENUI[name].safeParse(raw);
  return r.success ? { ok: true, spec: r.data } : { ok: false };
}

/** Table row cell → display string, by column format. */
export function formatCell(v: unknown, format?: "text" | "number" | "currency" | "percent"): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") {
    if (format === "currency") return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
    if (format === "percent") return `${(Math.abs(v) <= 1 ? v * 100 : v).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  return String(v);
}

/** Round axis ticks (steps of 1, 2, 2.5 or 5 × 10ⁿ); bars always include 0. */
export function chartTicks(values: number[], kind: "bar" | "line", target = 3): number[] {
  if (values.length === 0) return [0, 1];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (kind === "bar") {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (min === max) {
    max = max + (Math.abs(max) || 1);
    if (kind === "line") min = min - 1;
  }
  const rough = (max - min) / target;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Axis bounds for the chart: the first and last nice tick. */
export function chartDomain(values: number[], kind: "bar" | "line"): [number, number] {
  const t = chartTicks(values, kind);
  return [t[0], t[t.length - 1]];
}
