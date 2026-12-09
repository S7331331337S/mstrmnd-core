"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import type { EveToolPart } from "eve/react";
import {
  chartTicks,
  formatCell,
  parseGenUi,
  type ChartSpec,
  type ChoicesSpec,
  type ControlsCardSpec,
  type DocumentSpec,
  type GenUiName,
  type LinksSpec,
  type MetricsSpec,
  type PlanSpec,
  type ShaderSpec,
  type TableSpec,
} from "@/lib/genui";
import { ShaderCanvas, type ShaderStatus } from "@/app/_components/shader/shader-canvas";
import { ControlPanel, useControlValues } from "@/app/_components/controls";
import { describeValues, isDefault, type ControlSpec } from "@/lib/controls";
import { trackOs } from "./analytics";
import { Icon, type IconName } from "./icons";

/**
 * Renders a generative-UI tool call as its component. Everything drawn here
 * comes from a schema-validated spec of plain strings/numbers rendered as
 * React text nodes: no innerHTML, no model-supplied styles or scripts.
 */

const META: Record<GenUiName, { icon: IconName; label: string }> = {
  show_table: { icon: "table", label: "Table" },
  show_chart: { icon: "chart", label: "Chart" },
  show_metrics: { icon: "activity", label: "Metrics" },
  show_plan: { icon: "list", label: "Plan" },
  show_links: { icon: "link", label: "Links" },
  show_shader: { icon: "cube", label: "Shader" },
  show_controls: { icon: "bolt", label: "Controls" },
  show_document: { icon: "file", label: "Document" },
  ask_choices: { icon: "spark", label: "Choose" },
};

export function GenUiPart({
  part,
  onReply,
  answeredWith,
  busy,
  fallback,
}: {
  part: EveToolPart;
  onReply?: (text: string) => void;
  answeredWith?: string;
  busy?: boolean;
  fallback: React.ReactNode;
}) {
  const name = part.name as GenUiName;
  const meta = META[name];
  if (part.state !== "completed") {
    if (part.state === "failed" || part.state === "rejected" || part.state === "cancelled") return <>{fallback}</>;
    return (
      <Frame icon={meta.icon} title={meta.label} live>
        <div className="flex flex-col gap-2 p-4" aria-busy="true">
          <div className="h-3 w-1/3 bg-surface-3" />
          <div className="h-3 w-2/3 bg-surface-3" />
          <div className="h-3 w-1/2 bg-surface-3" />
        </div>
      </Frame>
    );
  }
  const parsed = parseGenUi(name, part.output);
  if (!parsed.ok) return <>{fallback}</>;
  switch (name) {
    case "show_table":
      return <GenTable spec={parsed.spec as TableSpec} />;
    case "show_chart":
      return <GenChart spec={parsed.spec as ChartSpec} />;
    case "show_metrics":
      return <GenMetrics spec={parsed.spec as MetricsSpec} />;
    case "show_plan":
      return <GenPlan spec={parsed.spec as PlanSpec} />;
    case "show_links":
      return <GenLinks spec={parsed.spec as LinksSpec} />;
    case "show_shader":
      return <GenShader spec={parsed.spec as ShaderSpec} onReply={onReply} busy={busy} />;
    case "show_controls":
      return <GenControls spec={parsed.spec as ControlsCardSpec} onReply={onReply} busy={busy} />;
    case "show_document":
      return <GenDocument spec={parsed.spec as DocumentSpec} />;
    case "ask_choices":
      return <GenChoices spec={parsed.spec as ChoicesSpec} onReply={onReply} answeredWith={answeredWith} busy={busy} />;
  }
}

function Frame({
  icon,
  title,
  meta,
  live,
  children,
}: {
  icon: IconName;
  title?: string;
  meta?: string;
  live?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={`genui prism-card pop ${live ? "loop-ring" : ""}`} data-genui>
      <header className={`flex items-center gap-2.5 border-b border-line px-3 py-2 ${live ? "sweep" : ""}`}>
        <Icon name={icon} size={13} className="text-muted-strong" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{title}</span>
        {meta && <span className="label shrink-0">{meta}</span>}
      </header>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ table */

export function GenTable({ spec }: { spec: TableSpec }) {
  const [all, setAll] = useState(false);
  const rows = all ? spec.rows : spec.rows.slice(0, 12);
  return (
    <Frame icon="table" title={spec.title ?? "Table"} meta={`${spec.rows.length} rows`}>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 bg-surface-2">
            <tr>
              {spec.columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={`label whitespace-nowrap border-b border-line px-3 py-2 font-normal ${
                    alignOf(c) === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-b-0 hover:bg-surface-2/60">
                {spec.columns.map((c) => (
                  <td
                    key={c.key}
                    className={`px-3 py-2 align-top text-foreground ${
                      alignOf(c) === "right" ? "mono text-right text-[12.5px] tabular-nums" : ""
                    }`}
                  >
                    {formatCell(r[c.key], c.format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(spec.rows.length > 12 || spec.caption) && (
        <footer className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-xs text-muted">
          <span>{spec.caption}</span>
          {spec.rows.length > 12 && (
            <button type="button" onClick={() => setAll((a) => !a)} className="label shrink-0 hover:text-foreground">
              {all ? "Show less" : `Show all ${spec.rows.length}`}
            </button>
          )}
        </footer>
      )}
    </Frame>
  );
}

function alignOf(c: TableSpec["columns"][number]): "left" | "right" {
  if (c.align) return c.align;
  return c.format && c.format !== "text" ? "right" : "left";
}

/* ------------------------------------------------------------------ chart */

const SERIES_STYLE = [
  { stroke: "var(--foreground)", fill: "var(--foreground)", dash: undefined, opacity: 1 },
  { stroke: "var(--muted-strong)", fill: "var(--muted-strong)", dash: "5 3", opacity: 0.75 },
  { stroke: "var(--muted)", fill: "var(--muted)", dash: "2 3", opacity: 0.6 },
  { stroke: "var(--faint)", fill: "var(--faint)", dash: "8 3 2 3", opacity: 0.5 },
];

function fmtNum(n: number, unit?: string): string {
  const abs = Math.abs(n);
  const s =
    abs >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : abs >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : abs >= 1e4 ? `${(n / 1e3).toFixed(0)}k` : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return unit ? (unit === "$" ? `$${s}` : `${s}${unit}`) : s;
}

export function GenChart({ spec }: { spec: ChartSpec }) {
  const W = 640;
  const H = 240;
  const pad = { l: 48, r: 12, t: 12, b: 28 };
  const n = spec.labels.length;
  const series = spec.series.map((s) => ({ ...s, values: s.values.slice(0, n) }));
  const ticks = chartTicks(series.flatMap((s) => s.values), spec.kind);
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - min) / (max - min));
  const plotW = W - pad.l - pad.r;
  const band = plotW / n;
  const x = (i: number) => pad.l + band * i + band / 2;
  const every = Math.ceil(n / 10);
  const summary = series.map((s) => `${s.name}: ${s.values.map((v, i) => `${spec.labels[i]} ${fmtNum(v, spec.unit)}`).join(", ")}`).join("; ");

  return (
    <Frame icon="chart" title={spec.title ?? "Chart"} meta={spec.kind === "bar" ? "Bar" : "Line"}>
      <div className="px-3 pt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${spec.title ?? "Chart"}. ${summary}`}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
              <text x={pad.l - 8} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill="var(--faint)" fontFamily="var(--font-mono)">
                {fmtNum(t, spec.unit)}
              </text>
            </g>
          ))}
          {spec.kind === "bar"
            ? series.map((s, si) => {
                const st = SERIES_STYLE[si % SERIES_STYLE.length];
                const bw = Math.max(2, (band * 0.7) / series.length);
                return s.values.map((v, i) => {
                  const bx = pad.l + band * i + band * 0.15 + bw * si;
                  const top = Math.min(y(v), y(0));
                  return (
                    <rect key={`${si}-${i}`} x={bx} y={top} width={bw - 1} height={Math.max(1, Math.abs(y(v) - y(0)))} fill={st.fill} opacity={st.opacity}>
                      <title>{`${s.name} · ${spec.labels[i]}: ${fmtNum(v, spec.unit)}`}</title>
                    </rect>
                  );
                });
              })
            : series.map((s, si) => {
                const st = SERIES_STYLE[si % SERIES_STYLE.length];
                const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
                return (
                  <g key={si}>
                    <polyline points={pts} fill="none" stroke={st.stroke} strokeWidth={1.75} strokeDasharray={st.dash} strokeLinejoin="round" />
                    {s.values.map((v, i) => (
                      <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill="var(--surface)" stroke={st.stroke} strokeWidth={1.5}>
                        <title>{`${s.name} · ${spec.labels[i]}: ${fmtNum(v, spec.unit)}`}</title>
                      </circle>
                    ))}
                  </g>
                );
              })}
          {spec.labels.map((l, i) =>
            i % every === 0 ? (
              <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--muted)" fontFamily="var(--font-mono)">
                {l.length > 10 ? `${l.slice(0, 9)}…` : l}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-2 text-xs text-muted">
        {series.map((s, si) => {
          const st = SERIES_STYLE[si % SERIES_STYLE.length];
          return (
            <span key={si} className="flex items-center gap-1.5">
              <svg width="16" height="8" aria-hidden="true">
                <line x1="0" x2="16" y1="4" y2="4" stroke={st.stroke} strokeWidth={spec.kind === "bar" ? 6 : 2} strokeDasharray={spec.kind === "bar" ? undefined : st.dash} opacity={spec.kind === "bar" ? st.opacity : 1} />
              </svg>
              {s.name}
            </span>
          );
        })}
        {spec.caption && <span className="ml-auto text-faint">{spec.caption}</span>}
      </footer>
    </Frame>
  );
}

/* ---------------------------------------------------------------- metrics */

const STATUS_MARK: Record<string, string> = {
  good: "bg-signal",
  warn: "bg-warn",
  bad: "bg-danger",
  neutral: "bg-faint",
};

export function GenMetrics({ spec }: { spec: MetricsSpec }) {
  return (
    <Frame icon="activity" title={spec.title ?? "Status"} meta={`${spec.metrics.length} metrics`}>
      <dl className="grid grid-cols-2 gap-px bg-line sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {spec.metrics.map((m, i) => (
          <div key={i} className="flex flex-col gap-1.5 bg-surface px-3 py-3">
            <dt className="label flex items-center gap-1.5">
              {m.status && <span className={`h-1.5 w-1.5 rounded-full ${STATUS_MARK[m.status]}`} aria-label={m.status} />}
              {m.label}
            </dt>
            <dd className="text-[22px] leading-none tracking-tight text-foreground tabular-nums">{m.value}</dd>
            {(m.delta || m.hint) && (
              <dd className="mono flex items-center gap-1.5 text-[11px] text-muted">
                {m.delta && (
                  <span className={m.trend === "up" ? "text-foreground" : ""}>
                    {m.trend === "up" ? "▲" : m.trend === "down" ? "▼" : m.trend === "flat" ? "▬" : ""} {m.delta}
                  </span>
                )}
                {m.hint && <span className="truncate text-faint">{m.hint}</span>}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </Frame>
  );
}

/* ------------------------------------------------------------------- plan */

const STEP_LABEL = { todo: "To do", doing: "In progress", done: "Done", blocked: "Blocked" } as const;

export function GenPlan({ spec }: { spec: PlanSpec }) {
  const done = spec.steps.filter((s) => s.status === "done").length;
  const pct = Math.round((done / spec.steps.length) * 100);
  return (
    <Frame icon="list" title={spec.title ?? "Plan"} meta={`${done}/${spec.steps.length} done`}>
      <div className="h-px bg-line">
        <div className="h-px bg-[image:var(--silver-linear)] transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <ol className="px-3 py-2">
        {spec.steps.map((s, i) => (
          <li key={i} className="relative flex gap-3 py-2">
            {i < spec.steps.length - 1 && <span className="absolute left-[9px] top-8 h-[calc(100%-20px)] w-px bg-line" />}
            <span
              className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center border ${
                s.status === "done" ? "border-foreground bg-foreground text-accent-ink" : "border-line-strong bg-surface-2"
              }`}
            >
              {s.status === "done" ? (
                <Icon name="check" size={11} />
              ) : s.status === "doing" ? (
                <span className="h-1.5 w-1.5 rounded-full bg-signal pulse" />
              ) : s.status === "blocked" ? (
                <Icon name="x" size={10} className="text-muted" />
              ) : (
                <span className="mono text-[9px] text-faint">{i + 1}</span>
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className={`text-[13.5px] ${s.status === "done" ? "text-muted" : "text-foreground"}`}>{s.title}</span>
              {s.detail && <span className="text-[12.5px] leading-relaxed text-muted">{s.detail}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
              <span className={`label ${s.status === "doing" || s.status === "blocked" ? "!text-foreground" : ""}`}>{STEP_LABEL[s.status]}</span>
              {s.owner && <span className="mono text-[10px] text-faint">{s.owner}</span>}
            </span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

/* ------------------------------------------------------------------ links */

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function GenLinks({ spec }: { spec: LinksSpec }) {
  return (
    <div className="pop grid gap-2 sm:grid-cols-2" data-genui>
      {spec.links.map((l, i) => (
        <a
          key={i}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          referrerPolicy="no-referrer"
          className="prism-card pressable group flex min-w-0 flex-col gap-1.5 px-3 py-3"
        >
          <span className="flex items-center gap-2">
            <Icon name="globe" size={12} className="text-faint" />
            <span className="mono truncate text-[11px] text-muted">{l.source ?? hostOf(l.url)}</span>
            <span className="ml-auto text-faint transition-transform group-hover:translate-x-0.5" aria-hidden="true">
              ↗
            </span>
          </span>
          <span className="line-clamp-2 text-[13.5px] text-foreground">{l.title}</span>
          {l.description && <span className="line-clamp-3 text-[12.5px] leading-relaxed text-muted">{l.description}</span>}
        </a>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------- shader */

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

const BACKEND_LABEL = { webgpu: "WebGPU", webgl2: "WebGL2" } as const;

/**
 * A fragment shader from the agent, drawn in a sandboxed iframe (see
 * lib/shader). Controls: play/pause. Honors prefers-reduced-motion by
 * starting paused on a still frame. Compile errors show here and can be
 * sent back to Maestro in one click.
 */
export function GenShader({ spec, onReply, busy }: { spec: ShaderSpec; onReply?: (text: string) => void; busy?: boolean }) {
  const [status, setStatus] = useState<ShaderStatus>({ state: "loading" });
  // Reduced motion starts on a still frame; the person can still press play.
  const reduced = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const paused = userPaused ?? reduced;
  const [sent, setSent] = useState(false);
  const animated = spec.uniforms?.time !== false;
  const knobs = useMemo<ControlSpec[]>(
    () => (spec.params ?? []).map((p) => ({ type: "number", key: p.key, label: p.label ?? p.key, min: p.min, max: p.max, step: p.step, value: p.value })),
    [spec.params],
  );
  const tune = useControlValues(knobs);
  const [tuneSent, setTuneSent] = useState(false);

  const title = spec.title || "Shader";
  const err = status.state === "error" ? status.error : null;
  const report = () => {
    if (!err || !onReply) return;
    const lines = err.errors.map((e) => `- ${e.line ? `line ${e.line}: ` : ""}${e.message}`).join("\n");
    onReply(
      err.kind === "unsupported" && spec.wgsl && !spec.glsl
        ? `The shader "${title}" can't run here (no WebGPU). Please send a GLSL ES 3.00 version with show_shader.`
        : `The shader "${title}" failed (${err.backend}):\n${lines}\nPlease fix it and call show_shader again.`,
    );
    setSent(true);
  };

  return (
    <Frame
      icon="cube"
      title={title}
      meta={status.state === "ready" ? BACKEND_LABEL[status.backend] : status.state === "error" ? "Error" : "Compiling"}
    >
      <div className="relative">
        <ShaderCanvas
          wgsl={spec.wgsl}
          glsl={spec.glsl}
          uniforms={spec.uniforms}
          params={spec.params}
          values={tune.values as Record<string, number>}
          aspect={spec.aspect}
          paused={paused}
          onStatus={setStatus}
          label={`${title} (shader output)`}
          className={err ? "opacity-30" : ""}
        />
        {err && (
          <div role="alert" className="absolute inset-0 flex flex-col gap-2 overflow-auto bg-surface/90 p-3" data-shader-error>
            <span className="label !text-foreground">{err.kind === "unsupported" ? "Can't run here" : err.kind === "compile" ? `${BACKEND_LABEL[err.backend as "webgpu" | "webgl2"] ?? "Shader"} compile error` : "Runtime error"}</span>
            <ul className="mono flex flex-col gap-1 text-[11.5px] text-muted-strong">
              {err.errors.map((e, i) => (
                <li key={i} className="break-words">
                  {e.line ? <span className="text-foreground">line {e.line} · </span> : null}
                  {e.message}
                </li>
              ))}
            </ul>
            {onReply && (
              <button
                type="button"
                onClick={report}
                disabled={busy || sent}
                className="chrome-fill pressable mt-auto h-8 w-fit px-3 text-[12.5px] disabled:opacity-40"
              >
                {sent ? "Sent to Maestro" : err.kind === "unsupported" ? "Ask for a GLSL version" : "Send error to Maestro"}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-2">
        {animated && status.state === "ready" && (
          <button
            type="button"
            onClick={() => setUserPaused(!paused)}
            aria-pressed={paused}
            aria-label={paused ? "Play shader" : "Pause shader"}
            className="icon-btn pressable flex h-7 w-7 items-center justify-center"
          >
            <Icon name={paused ? "play" : "pause"} size={12} />
          </button>
        )}
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{spec.caption ?? (animated ? "Animated · 30 fps cap" : "Static")}</span>
      </div>
      {knobs.length > 0 && (
        <ControlPanel
          title="Parameters"
          controls={knobs}
          values={tune.values}
          onChange={(next) => {
            tune.set(next);
            setTuneSent(false);
          }}
          onReset={tune.reset}
          compact
          className="border-0 border-t"
          footer={
            onReply && (
              <button
                type="button"
                disabled={busy || tuneSent || isDefault(knobs, tune.values)}
                onClick={() => {
                  trackOs("controls_apply", { card: "show_shader" });
                  onReply(`Parameter values for the shader "${title}": ${describeValues(knobs, tune.values)}. Keep these as the new defaults.`);
                  setTuneSent(true);
                }}
                className="label hover:!text-foreground disabled:opacity-40"
              >
                {tuneSent ? "Sent to Maestro" : "Send values to Maestro"}
              </button>
            )
          }
        />
      )}
      <details className="border-t border-line text-[12px]">
        <summary className="label cursor-pointer px-3 py-2 hover:text-foreground">Source</summary>
        <div className="flex flex-col gap-2 px-3 pb-3">
          {spec.wgsl && <pre className="mono max-h-56 overflow-auto bg-surface-2 p-2 text-[11px] leading-snug text-muted-strong" data-shader-source="wgsl">{spec.wgsl}</pre>}
          {spec.glsl && <pre className="mono max-h-56 overflow-auto bg-surface-2 p-2 text-[11px] leading-snug text-muted-strong" data-shader-source="glsl">{spec.glsl}</pre>}
        </div>
      </details>
    </Frame>
  );
}

/* --------------------------------------------------------------- controls */

/**
 * A document artifact, rendered as a card. Content is plain text in a React
 * text node — never innerHTML. Long documents are capped in the transcript;
 * the full text lives in the artifacts panel. A code artifact shows its
 * source path: the panel is the canvas on production code, and the path is
 * where the code lives.
 */
const KIND_LABEL = { text: "Text", code: "Code", sheet: "Sheet" } as const;
const DOC_PREVIEW_CHARS = 4000;

export function GenDocument({ spec }: { spec: DocumentSpec }) {
  const truncated = spec.content.length > DOC_PREVIEW_CHARS;
  const shown = truncated ? spec.content.slice(0, DOC_PREVIEW_CHARS) : spec.content;
  const meta = `${KIND_LABEL[spec.kind]}${spec.version ? ` · v${spec.version}` : ""}`;
  return (
    <Frame icon="file" title={spec.title} meta={meta}>
      {spec.sourcePath && (
        <p className="mono flex items-center gap-1.5 truncate border-b border-line px-3 py-2 text-[11.5px] text-muted" title={spec.sourcePath}>
          <Icon name="file" size={11} className="text-faint" />
          <span className="truncate">{spec.sourcePath}</span>
        </p>
      )}
      <div className="max-h-[420px] overflow-auto px-4 py-3">
        <pre className={`${spec.kind === "code" || spec.kind === "sheet" ? "mono text-[12px] leading-relaxed" : "text-[13.5px] leading-relaxed"} whitespace-pre-wrap break-words text-foreground`}>
          {shown}
        </pre>
      </div>
      {truncated && (
        <footer className="border-t border-line px-3 py-2 text-xs text-muted">
          Preview of the first {DOC_PREVIEW_CHARS.toLocaleString()} characters — the full document is in the artifacts panel.
        </footer>
      )}
    </Frame>
  );
}

/**
 * A panel of knobs the agent declared. Values are clamped to the declared
 * ranges; pressing the button sends them back to Maestro as a message.
 */
export function GenControls({ spec, onReply, busy }: { spec: ControlsCardSpec; onReply?: (text: string) => void; busy?: boolean }) {
  const t = useControlValues(spec.controls);
  const [sentValues, setSentValues] = useState<string | null>(null);
  const summary = describeValues(spec.controls, t.values);
  const title = spec.title || "Controls";
  return (
    <Frame icon="bolt" title={title} meta={`${spec.controls.length} control${spec.controls.length === 1 ? "" : "s"}`}>
      {spec.description && <p className="border-b border-line px-4 py-2.5 text-[12.5px] text-muted">{spec.description}</p>}
      <ControlPanel
        controls={spec.controls}
        values={t.values}
        onChange={(next) => {
          t.set(next);
        }}
        onReset={t.reset}
        title={isDefault(spec.controls, t.values) ? undefined : "Adjusted"}
        className="border-0"
        footer={
          onReply && (
            <button
              type="button"
              disabled={busy || sentValues === summary}
              onClick={() => {
                trackOs("controls_apply", { card: "show_controls" });
                onReply(`Control values for "${title}": ${summary}.`);
                setSentValues(summary);
              }}
              className="chrome-fill pressable h-8 px-3 text-[12.5px] disabled:opacity-40"
            >
              {sentValues === summary ? "Sent to Maestro" : (spec.applyLabel ?? "Send values to Maestro")}
            </button>
          )
        }
      />
    </Frame>
  );
}

/* ---------------------------------------------------------------- choices */

export function GenChoices({
  spec,
  onReply,
  answeredWith,
  busy,
}: {
  spec: ChoicesSpec;
  onReply?: (text: string) => void;
  answeredWith?: string;
  busy?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const answer = answeredWith ?? picked;
  const locked = answer !== null && answer !== undefined;
  const disabled = locked || busy || !onReply;
  const choose = (text: string) => {
    if (disabled) return;
    setPicked(text);
    onReply?.(text);
  };
  return (
    <Frame icon="spark" title={spec.prompt} meta={locked ? "Answered" : "Choose one"}>
      <div className="flex flex-col gap-2 p-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={spec.prompt}>
          {spec.options.map((o) => {
            const chosen = locked && answer === o.label;
            return (
              <button
                key={o.id}
                type="button"
                disabled={disabled}
                onClick={() => choose(o.label)}
                aria-pressed={chosen}
                className={`pressable flex min-w-0 max-w-full flex-col items-start gap-0.5 px-3 py-2 text-left ${
                  chosen
                    ? "chrome-fill"
                    : "border border-line-strong bg-surface-2 text-foreground hover:border-foreground disabled:opacity-50 disabled:hover:border-line-strong"
                }`}
              >
                <span className="text-[13px]">{o.label}</span>
                {o.description && <span className={`text-[11.5px] ${chosen ? "opacity-80" : "text-muted"}`}>{o.description}</span>}
              </button>
            );
          })}
        </div>
        {spec.allowOther && !locked && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (other.trim()) choose(other.trim());
            }}
          >
            <input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              disabled={disabled}
              maxLength={300}
              placeholder="Something else…"
              aria-label="Other answer"
              className="h-9 min-w-0 flex-1 border border-line bg-surface-2 px-3 text-[13px] text-foreground outline-none placeholder:text-faint"
            />
            <button type="submit" disabled={disabled || !other.trim()} className="chrome-fill pressable h-9 px-3 text-[13px] disabled:opacity-40">
              Send
            </button>
          </form>
        )}
        {locked && !spec.options.some((o) => o.label === answer) && (
          <p className="text-xs text-muted">You answered: {answer}</p>
        )}
      </div>
    </Frame>
  );
}
