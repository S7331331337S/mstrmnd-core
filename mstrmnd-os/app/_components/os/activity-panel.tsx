"use client";
import type { ReactNode } from "react";

import type { EveMessage, EveToolPart } from "eve/react";
import { ROSTER } from "@/app/_components/roster";
import { Icon } from "./icons";
import { stateLabel, toolIcon } from "./transcript";

/**
 * Live inspector for the conversation: what needs you, what's running, which
 * minds were involved and every tool call — derived from the same messages
 * the transcript renders, so it can never disagree with it.
 */
export interface GatewayInfo {
  primary: string;
  fallbacks: string[];
  runs: number;
  lastModel?: string;
  /** The model the person picked for this chat (absent = the default). */
  selected?: string;
  /** Reasoning level they picked, if any. */
  reasoning?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    costUsd?: number;
  };
}

function sameModel(a: string, b: string) {
  const tail = (s: string) => s.split("/").pop() ?? s;
  return a === b || tail(a) === tail(b);
}

function fmt(n: number) {
  return n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function ActivityPanel({
  messages,
  status,
  provider,
  subagentEvents,
  gateway,
}: {
  messages: readonly EveMessage[];
  status: string;
  provider: string;
  subagentEvents: number;
  gateway?: GatewayInfo;
}) {
  const calls = messages.flatMap((m) =>
    m.parts.filter((p): p is EveToolPart => p.type === "tool" && !p.hidden),
  );
  const pending = calls.filter((c) => c.interaction?.status === "open" && c.interaction.request.kind !== "sign-in");
  const live = calls.filter((c) => ["streaming", "requested", "running", "blocked"].includes(c.state));
  const runs = calls.filter((c) => !c.parentCallId && calls.some((k) => k.parentCallId === c.callId));
  const delegated = calls.filter((c) => c.kind === "agent" || c.name === "agent");
  const turns = messages.filter((m) => m.role === "user").length;
  const involved = new Set(["maestro"]);
  for (const d of delegated) {
    const text = `${d.label} ${JSON.stringify(d.input ?? "")}`.toLowerCase();
    for (const r of ROSTER) if (text.includes(r.id) || text.includes(r.title.toLowerCase())) involved.add(r.id);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <span className="label-grid flex items-center gap-2">
          <Icon name="activity" size={14} /> Activity
        </span>
        <span className="label flex items-center gap-1.5">
          <span className={`h-1.5 w-1.5 rounded-full ${status === "idle" ? "bg-faint" : "bg-accent pulse"}`} />
          {status}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <dl className="grid grid-cols-3 gap-px border-b border-line bg-line">
          {[
            ["Turns", turns],
            ["Tools", calls.length],
            ["Subagent", subagentEvents || delegated.length],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 bg-surface px-4 py-3">
              <dt className="label">{k}</dt>
              <dd className="display-pixel text-xl text-foreground">{v}</dd>
            </div>
          ))}
        </dl>

        {pending.length > 0 && (
          <Section title="Needs you" count={pending.length}>
            {pending.map((c) => (
              <a
                key={c.callId}
                href={`#ix-${c.interaction!.interactionId}`}
                className="attention flex items-center gap-3 border border-foreground bg-surface-2 px-3 py-2.5"
              >
                <Icon name="shield" size={14} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{c.label}</span>
                <span className="label !text-foreground">Review</span>
              </a>
            ))}
          </Section>
        )}

        <Section title="Live now" count={live.length}>
          {live.length === 0 ? (
            <Empty>{status === "idle" ? "Nothing running." : "Maestro is thinking…"}</Empty>
          ) : (
            live.map((c) => <CallRow key={c.callId} call={c} />)
          )}
        </Section>

        {runs.length > 0 && (
          <Section title="Runs" count={runs.length}>
            {runs.map((r) => {
              const steps = calls.filter((k) => k.parentCallId === r.callId);
              const done = steps.filter((s) => s.state === "completed").length;
              return (
                <div key={r.callId} className="flex flex-col gap-2 border border-line px-3 py-2.5">
                  <span className="flex items-center gap-2 text-[13px] text-foreground">
                    <Icon name="flow" size={14} /> <span className="truncate">{r.label}</span>
                  </span>
                  <span className="flex h-1 w-full gap-px">
                    {steps.map((s) => (
                      <span
                        key={s.callId}
                        className={`h-full flex-1 ${
                          s.state === "completed" ? "bg-foreground" : s.state === "running" ? "bg-muted pulse" : "bg-line-strong"
                        }`}
                      />
                    ))}
                  </span>
                  <span className="label">
                    {done}/{steps.length} steps · {stateLabel(r.state)}
                  </span>
                </div>
              );
            })}
          </Section>
        )}

        <Section title="Minds" count={involved.size}>
          <div className="flex flex-wrap gap-1.5">
            {ROSTER.map((m) => {
              const on = involved.has(m.id);
              return (
                <span
                  key={m.id}
                  className={`flex items-center gap-1.5 border px-2 py-1 text-[12px] ${
                    on ? "border-line-strong text-foreground" : "border-line text-faint"
                  }`}
                >
                  <span className={`h-1 w-1 rounded-full ${on ? "bg-accent" : "bg-line-strong"}`} />
                  {m.title}
                </span>
              );
            })}
          </div>
        </Section>

        {gateway && <GatewaySection gateway={gateway} provider={provider} />}

        <Section title="Timeline" count={calls.length}>
          {calls.length === 0 ? (
            <Empty>Tool calls appear here as Maestro works.</Empty>
          ) : (
            <ol className="flex flex-col">
              {calls
                .slice(-20)
                .map((c) => (
                  <li key={c.callId} className={c.parentCallId ? "pl-4" : ""}>
                    <CallRow call={c} compact />
                  </li>
                ))}
            </ol>
          )}
        </Section>
      </div>

      <div className="shrink-0 border-t border-line px-4 py-3">
        <span className="label">Runtime · eve · model {provider}</span>
      </div>
    </div>
  );
}

function GatewaySection({ gateway, provider }: { gateway: GatewayInfo; provider: string }) {
  const onFallback = gateway.lastModel !== undefined && !sameModel(gateway.lastModel, gateway.primary);
  const u = gateway.usage;
  return (
    <Section title={provider === "gateway" ? "AI Gateway" : "Model"}>
      <div className="flex flex-col gap-1.5 border border-line px-3 py-2.5" data-active-model>
        <span className="flex items-center justify-between gap-2">
          <span className="label">Active model</span>
          {gateway.selected ? <span className="label !text-foreground">Your pick</span> : <span className="label">Default</span>}
        </span>
        <span className="mono truncate text-[12.5px] text-foreground">{gateway.primary}</span>
        {gateway.reasoning && <span className="mono text-[11px] text-faint">reasoning {gateway.reasoning}</span>}
        {gateway.lastModel && (
          <span className="flex items-center justify-between gap-2 border-t border-line pt-1.5">
            <span className="label">Last run</span>
            <span className={`mono truncate text-[11px] ${onFallback ? "text-foreground" : "text-faint"}`}>
              {gateway.lastModel}
              {onFallback ? " · fallback" : ""}
            </span>
          </span>
        )}
        {onFallback ? (
          <span className="mono truncate text-[11px] text-faint">{gateway.primary} unavailable</span>
        ) : gateway.fallbacks.length > 0 ? (
          <span className="mono truncate text-[11px] text-faint">fallback {gateway.fallbacks.join(" → ")}</span>
        ) : null}
      </div>
      <dl className="grid grid-cols-3 gap-px border border-line bg-line">
        {[
          ["Runs", String(gateway.runs)],
          ["Tokens in/out", u ? `${fmt(u.inputTokens)}/${fmt(u.outputTokens)}` : "—"],
          ["Cost", u?.costUsd !== undefined ? `$${u.costUsd.toFixed(u.costUsd < 0.01 ? 4 : 2)}` : "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 bg-surface px-2.5 py-2">
            <dt className="label !tracking-[0.1em]">{k}</dt>
            <dd className="mono text-[12px] text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-b border-line px-4 py-4">
      <div className="flex items-center justify-between">
        <span className="label">{title}</span>
        {count !== undefined && <span className="mono text-[10px] text-faint">{count}</span>}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[12.5px] text-faint">{children}</p>;
}

function CallRow({ call, compact = false }: { call: EveToolPart; compact?: boolean }) {
  const live = ["streaming", "requested", "running", "blocked"].includes(call.state);
  return (
    <div className={`flex items-center gap-2.5 ${compact ? "py-1.5" : "border border-line px-3 py-2"} ${live && !compact ? "sweep" : ""}`}>
      <Icon name={toolIcon(call)} size={13} className={live ? "text-foreground" : "text-muted"} />
      <span className={`min-w-0 flex-1 truncate text-[12.5px] ${live ? "text-foreground" : "text-muted-strong"}`}>
        {call.label}
      </span>
      <span className="label shrink-0">{stateLabel(call.state)}</span>
    </div>
  );
}
