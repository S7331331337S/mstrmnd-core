"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { ControlPanel } from "@/app/_components/controls";
import type { CatalogState } from "./use-model-catalog";
import type { GatewayModel, ReasoningLevel } from "@/lib/models/catalog";
import { FEATURED_MODELS, groupByProvider } from "@/lib/models/catalog";
import { capabilityChips, formatContext, formatPrice, matchesQuery } from "@/lib/models/format";
import { DEFAULT_REASONING, type ModelParams } from "@/lib/models/select";
import type { ModelPref } from "@/lib/chat-model-prefs";
import { canRead, modelCaps, type InputNeed } from "@/lib/model-capabilities";
import type { ControlSpec, ControlValues } from "@/lib/controls";

/** Slider range for max output: models can list up to 1M, which makes a useless dial. */
const MAX_TOKENS_CAP = 65_536;

/** The settings a model supports, as control specs (values come from the pick or the model default). */
export function paramControls(m: GatewayModel, params: ModelParams): ControlSpec[] {
  const out: ControlSpec[] = [];
  if (m.reasoning && m.reasoningLevels.length > 1) {
    const levels = m.reasoningLevels;
    const fallback: ReasoningLevel = levels.includes(DEFAULT_REASONING) ? DEFAULT_REASONING : levels[Math.floor(levels.length / 2)];
    out.push({
      type: "select",
      key: "reasoning",
      label: "Reasoning",
      hint: "How long the model thinks before answering.",
      options: levels.map((l) => ({ value: l, label: l })),
      value: params.reasoning && levels.includes(params.reasoning) ? params.reasoning : fallback,
    });
  }
  if (m.temperature) {
    out.push({ type: "number", key: "temperature", label: "Temperature", min: 0, max: 2, step: 0.05, value: params.temperature ?? 1 });
  }
  const cap = Math.min(m.maxOutput || MAX_TOKENS_CAP, MAX_TOKENS_CAP);
  if (cap > 1024) {
    out.push({
      type: "number",
      key: "maxOutputTokens",
      label: "Max output",
      min: 256,
      max: cap,
      step: 256,
      value: Math.min(Math.max(params.maxOutputTokens ?? cap, 256), cap),
      unit: " tok",
    });
  }
  if (m.topP) out.push({ type: "number", key: "topP", label: "Top-p", min: 0, max: 1, step: 0.05, value: params.topP ?? 1 });
  return out;
}

/** Defaults the controls start from; a value equal to its default isn't sent. */
function defaultsFor(m: GatewayModel): ControlValues {
  const d: ControlValues = {};
  for (const c of paramControls(m, {})) d[c.key] = c.value;
  return d;
}

function toParams(m: GatewayModel, values: ControlValues): ModelParams {
  const d = defaultsFor(m);
  const p: ModelParams = {};
  if (values.reasoning !== undefined && values.reasoning !== d.reasoning) p.reasoning = values.reasoning as ReasoningLevel;
  if (typeof values.temperature === "number" && values.temperature !== d.temperature) p.temperature = values.temperature;
  if (typeof values.maxOutputTokens === "number" && values.maxOutputTokens !== d.maxOutputTokens) p.maxOutputTokens = values.maxOutputTokens;
  if (typeof values.topP === "number" && values.topP !== d.topP) p.topP = values.topP;
  return p;
}

function short(id: string) {
  return id.split("/").pop() ?? id;
}

/**
 * Header control: the model this chat uses, a searchable list of everything
 * the AI Gateway offers for chat (featured models first, then by provider),
 * and the settings the chosen model supports. The pick is per chat and is
 * validated again on the server, so it can only ever narrow, never break, a turn.
 */
export function ModelSwitcher({
  catalog,
  pref,
  defaultModel,
  need,
  disabled,
  onChange,
}: {
  catalog: CatalogState;
  pref: ModelPref;
  defaultModel: string;
  need: InputNeed;
  disabled?: boolean;
  onChange: (pref: ModelPref) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const active = pref.model ?? defaultModel;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const models = useMemo(() => (catalog.status === "ready" ? catalog.data.models : []), [catalog]);
  const current = models.find((m) => m.id === active);
  const grouped = useMemo(() => groupByProvider(models.filter((m) => matchesQuery(m, query))), [models, query]);
  const showFeatured = query.trim() === "";
  const reasoning = current && paramControls(current, pref.params).find((c) => c.key === "reasoning")?.value;
  const blocked = !canRead(modelCaps(active), need);

  return (
    <div ref={root} className="relative" data-model-switcher>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Choose the model for this chat"
        className="flex h-8 max-w-[220px] items-center gap-2 border border-line px-2.5 text-xs text-muted hover:text-foreground disabled:opacity-50"
      >
        <Icon name="bolt" size={13} />
        <span className="mono truncate text-foreground">{current?.name ?? short(active)}</span>
        {typeof reasoning === "string" && <span className="label hidden sm:inline">{reasoning}</span>}
        {blocked && <span className="label !text-foreground" title="This model can't read the attached files">!</span>}
        <Icon name="chevron" size={11} className={open ? "rotate-180" : ""} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Model"
          className="absolute right-0 top-full z-40 mt-1 flex max-h-[min(78vh,640px)] w-[min(94vw,440px)] flex-col border border-line-strong bg-background shadow-2xl"
          style={{ boxShadow: "0 24px 60px -20px rgb(0 0 0 / 0.7)" }}
        >
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Icon name="search" size={13} className="text-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={catalog.status === "ready" ? `Search ${models.length} models` : "Loading models…"}
              aria-label="Search models"
              className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
            />
            {catalog.status === "ready" && catalog.data.source !== "live" && (
              <span className="label" title="The Gateway list couldn't be refreshed; showing the last known models.">
                cached
              </span>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto" data-model-list>
            {catalog.status === "error" && <p className="px-4 py-6 text-[13px] text-muted">Couldn&apos;t load the model list. Maestro will use {short(defaultModel)}.</p>}
            {catalog.status === "loading" && <p className="px-4 py-6 text-[13px] text-muted">Loading the AI Gateway catalog…</p>}
            {showFeatured && grouped.featured.length > 0 && (
              <Group title="Featured">
                {grouped.featured.map((m) => (
                  <Row key={m.id} m={m} active={m.id === active} isDefault={m.id === defaultModel} need={need} onPick={() => pick(m)} />
                ))}
              </Group>
            )}
            {grouped.groups.map((g) => (
              <Group key={g.provider} title={g.provider}>
                {g.models
                  .filter((m) => !showFeatured || !(FEATURED_MODELS as readonly string[]).includes(m.id))
                  .map((m) => (
                    <Row key={m.id} m={m} active={m.id === active} isDefault={m.id === defaultModel} need={need} onPick={() => pick(m)} />
                  ))}
              </Group>
            ))}
            {catalog.status === "ready" && grouped.groups.length === 0 && <p className="px-4 py-6 text-[13px] text-muted">No chat model matches “{query}”.</p>}
          </div>

          {current && (
            <div className="border-t border-line" data-model-settings>
              <ControlPanel
                compact
                title={`${current.name} settings`}
                controls={paramControls(current, pref.params)}
                values={Object.fromEntries(paramControls(current, pref.params).map((c) => [c.key, c.value]))}
                onChange={(values) => onChange({ ...pref, params: toParams(current, values) })}
                onReset={() => onChange({ ...pref, params: {} })}
                className="border-0"
              />
            </div>
          )}
          {pref.model && pref.model !== defaultModel && (
            <button
              type="button"
              onClick={() => onChange({ params: {} })}
              className="label border-t border-line px-3 py-2.5 text-left hover:!text-foreground"
            >
              Use the default ({short(defaultModel)})
            </button>
          )}
        </div>
      )}
    </div>
  );

  function pick(m: GatewayModel) {
    // A new model starts from its own defaults; settings from another model don't carry over.
    onChange({ model: m.id === defaultModel ? undefined : m.id, params: {} });
    setOpen(false);
    setQuery("");
  }
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="label-grid sticky top-0 z-10 border-b border-line bg-background px-3 py-1.5">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Row({ m, active, isDefault, need, onPick }: { m: GatewayModel; active: boolean; isDefault: boolean; need: InputNeed; onPick: () => void }) {
  const unreadable = !canRead({ images: m.vision, pdfs: m.files }, need);
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-current={active}
        data-model-id={m.id}
        className={`flex w-full flex-col gap-1 border-b border-line px-3 py-2.5 text-left transition-colors hover:bg-surface-2 ${active ? "bg-surface" : ""}`}
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{m.name}</span>
          {isDefault && <span className="label">default</span>}
          {active && <Icon name="check" size={13} />}
        </span>
        <span className="mono truncate text-[11px] text-faint">{m.id}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="mono tabular text-[11px] text-muted">{formatContext(m.contextWindow)} ctx</span>
          <span className="mono tabular text-[11px] text-muted" title="USD per 1M input / output tokens">
            {formatPrice(m)} /1M
          </span>
          {capabilityChips(m).map((c) => (
            <span key={c} className="label">
              {c}
            </span>
          ))}
        </span>
        {unreadable && <span className="text-[11px] text-muted">Can&apos;t read the files attached to this message.</span>}
      </button>
    </li>
  );
}
