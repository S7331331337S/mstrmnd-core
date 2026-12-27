"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { createAgent, registerTools, type AgentAction } from "@ui-sdk/react/agent";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "@ui-sdk/react/number-input";
import { ControlPanel } from "@/app/_components/controls";
import { ChromeField } from "@/chrome-field";
import { formatNumber, type ControlValues } from "@/lib/controls";
import { DESK_KEYS, DESK_SPECS, FADERS, KNOBS, SCENES, clampDesk, isDeskKey, type DeskKey } from "@/lib/lab/desk-controls";
import { MAX_AUTO_STEPS, MAX_USER_MESSAGES, parseDeskTool, type DeskToolOutput } from "@/lib/lab/desk-tools";
import { deskReducer, initialDesk, touchedKeys } from "@/lib/lab/desk-store";

/* ------------------------------------------------------------ UI SDK bridge */

const LABEL_TO_KEY = new Map(DESK_KEYS.map((k) => [DESK_SPECS[k].label.toLowerCase(), k]));
let allowStep: (step: AgentAction) => boolean = () => false;
let bridge: ReturnType<typeof createAgent> | null = null;
/** One bridge for the page, made before the desk renders so it hears every NumberInput mount. */
function getBridge() {
  if (!bridge && typeof window !== "undefined") bridge = createAgent({ allow: (step) => allowStep(step), timeout: 15_000 });
  return bridge;
}

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const useReducedMotion = () =>
  useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);

const EXAMPLE_PROMPTS = [
  "Make it darker and slower, then sweep the specular up",
  "Make it calmer, then sweep the specular up",
  "Ease it to the right and raise the specular",
] as const;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/* --------------------------------------------------------------- transcript */

type ToolView = { kind: "tool"; id: string; name: string; input: unknown; state: "running" | "done" | "error"; output?: DeskToolOutput; errorText?: string };
type TextView = { kind: "text"; id: string; role: "user" | "assistant"; text: string };
type Item = ToolView | TextView;

function fromChat(messages: UIMessage[]): Item[] {
  const out: Item[] = [];
  for (const m of messages) {
    m.parts.forEach((p, i) => {
      const id = `${m.id}-${i}`;
      if (p.type === "text" && p.text.trim()) out.push({ kind: "text", id, role: m.role === "user" ? "user" : "assistant", text: p.text });
      else if (p.type.startsWith("tool-")) {
        const tp = p as { type: string; state: string; input?: unknown; output?: unknown; errorText?: string; toolCallId: string };
        out.push({
          kind: "tool",
          id: tp.toolCallId,
          name: tp.type.slice(5),
          input: tp.input,
          state: tp.state === "output-available" ? "done" : tp.state === "output-error" ? "error" : "running",
          output: tp.output as DeskToolOutput | undefined,
          errorText: tp.errorText,
        });
      }
    });
  }
  return out;
}

function toolLine(t: ToolView): string {
  const i = (t.input ?? {}) as Record<string, unknown>;
  const label = isDeskKey(i.id) ? DESK_SPECS[i.id].label : String(i.id ?? i.name ?? "");
  if (t.name === "set_control") return `set ${label} → ${i.value ?? "…"}`;
  if (t.name === "sweep") return `sweep ${label} → ${i.to ?? "…"}`;
  if (t.name === "apply_scene") return `scene ${String(i.name ?? "…")}`;
  return t.name;
}

function ToolChip({ t }: { t: ToolView }) {
  const o = t.output;
  const status = t.state === "running" ? "running" : t.state === "error" || o?.status === "error" ? "error" : o?.status ?? "done";
  const note =
    status === "running"
      ? "turning…"
      : status === "skipped"
        ? "skipped: you were holding it"
        : status === "error"
          ? (o && o.status === "error" ? o.message : t.errorText) ?? "failed"
          : o && o.status === "applied" && o.clamped
            ? `clamped to ${o.value}`
            : "applied";
  return (
    <div className="desk-chip mono" data-status={status} data-tool-chip={t.name}>
      <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-[color:var(--chrome-mid)]" />
      <span className="text-foreground">{toolLine(t)}</span>
      <span className="text-muted-strong">· {note}</span>
    </div>
  );
}

/* --------------------------------------------------------------------- desk */

export function MixingDesk({ liveChat }: { liveChat: boolean }) {
  getBridge();
  const reduced = useReducedMotion();
  const [desk, dispatch] = useReducer(deskReducer, undefined, () => initialDesk());
  const deskRef = useRef(desk);
  deskRef.current = desk;

  const held = useRef<DeskKey | null>(null);
  const [heldKey, setHeldKey] = useState<DeskKey | null>(null);
  /** Agent call that is writing each control right now (for attributing NumberInput changes). */
  const inflight = useRef(new Map<DeskKey, string>());
  /** Writes the human vetoed, as `${callId}:${key}`. */
  const vetoed = useRef(new Set<string>());
  /** Running sweeps per control, so a grab stops exactly that one. */
  const sweeps = useRef(new Map<DeskKey, AbortController>());
  const turn = useRef<AbortController | null>(null);
  const [pulse, setPulse] = useState<Partial<Record<DeskKey, "a" | "b">>>({});
  const lastPulseCall = useRef(new Map<DeskKey, string>());

  // The UI SDK permission hook: the agent may only set the desk's own number inputs, and never one a person is holding.
  useEffect(() => {
    allowStep = (step) => {
      const key = LABEL_TO_KEY.get((step.label ?? "").toLowerCase());
      if (!key || step.action !== "setValue") return false;
      return held.current !== key;
    };
    const b = getBridge();
    const off = b ? registerTools(b, { allow: (step) => !step.confirm }) : () => {};
    return () => {
      off();
      allowStep = () => false;
    };
  }, []);

  const release = useCallback(() => {
    held.current = null;
    setHeldKey(null);
  }, []);
  useEffect(() => {
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [release]);

  /** A person took this control: stop any agent motion on it at once. */
  const humanTakes = useCallback((key: DeskKey) => {
    sweeps.current.get(key)?.abort();
  }, []);

  const grab = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.("[data-control]") as HTMLElement | null;
    const key = el?.dataset.control;
    if (!isDeskKey(key)) return;
    held.current = key;
    setHeldKey(key);
    humanTakes(key);
  };

  const onPanel = (next: ControlValues, changed: string) => {
    const keys = changed === "*" ? DESK_KEYS : isDeskKey(changed) ? [changed] : [];
    for (const k of keys) {
      const v = next[k];
      if (typeof v !== "number") continue;
      humanTakes(k);
      dispatch({ type: "human", key: k, value: v });
    }
  };

  const bumpPulse = (key: DeskKey, callId: string) => {
    if (lastPulseCall.current.get(key) === callId) return;
    lastPulseCall.current.set(key, callId);
    setPulse((p) => ({ ...p, [key]: p[key] === "a" ? "b" : "a" }));
  };

  /** NumberInput change: agent writes are attributed to their call and vetoed while a person holds the control. */
  const onExact = (key: DeskKey, raw: number | null, details: { source: string; cancel: () => void }) => {
    if (raw === null) return;
    const { value } = clampDesk(key, raw);
    if (details.source === "agent") {
      const callId = inflight.current.get(key) ?? "agent";
      if (held.current === key || sweeps.current.get(key)?.signal.aborted) {
        details.cancel();
        vetoed.current.add(`${callId}:${key}`);
        dispatch({ type: "skip", key, value, callId });
        return;
      }
      dispatch({ type: "agent", key, value, callId });
      bumpPulse(key, callId);
      return;
    }
    humanTakes(key);
    dispatch({ type: "human", key, value });
  };

  /** One agent write through the UI SDK bridge. Resolves false when the human won. */
  const agentWrite = useCallback(async (key: DeskKey, value: number, callId: string, signal: AbortSignal): Promise<boolean> => {
    const b = getBridge();
    if (!b) return false;
    if (held.current === key || signal.aborted) {
      dispatch({ type: "skip", key, value, callId });
      return false;
    }
    if (deskRef.current.values[key] === value) {
      dispatch({ type: "agent", key, value, callId });
      return true;
    }
    inflight.current.set(key, callId);
    const res = await b.act({ steps: [{ ref: DESK_SPECS[key].label, action: "setValue", args: [value] }] }, { signal }).catch(() => ({ ok: false }));
    inflight.current.delete(key);
    if (vetoed.current.delete(`${callId}:${key}`)) return false;
    if (!res.ok) {
      dispatch({ type: "skip", key, value, callId });
      return false;
    }
    return true;
  }, []);

  /** Glide a control like a hand on the knob; stops the moment a person takes it. */
  const sweep = useCallback(
    async (key: DeskKey, to: number, ms: number, callId: string, outer: AbortSignal): Promise<boolean> => {
      sweeps.current.get(key)?.abort();
      const ctrl = new AbortController();
      const stop = () => ctrl.abort();
      outer.addEventListener("abort", stop, { once: true });
      sweeps.current.set(key, ctrl);
      try {
        if (held.current === key) {
          dispatch({ type: "skip", key, value: to, callId });
          return false;
        }
        const from = deskRef.current.values[key];
        if (reduced || ms <= 0) return await agentWrite(key, to, callId, ctrl.signal);
        const t0 = performance.now();
        let last = from;
        for (;;) {
          await wait(40, ctrl.signal);
          if (ctrl.signal.aborted || held.current === key) {
            dispatch({ type: "skip", key, value: to, callId });
            return false;
          }
          const t = Math.min(1, (performance.now() - t0) / ms);
          const v = clampDesk(key, from + (to - from) * ease(t)).value;
          if (v !== last) {
            if (!(await agentWrite(key, v, callId, ctrl.signal))) {
              dispatch({ type: "skip", key, value: to, callId });
              return false;
            }
            last = v;
          }
          if (t >= 1) return true;
        }
      } finally {
        outer.removeEventListener("abort", stop);
        if (sweeps.current.get(key) === ctrl) sweeps.current.delete(key);
      }
    },
    [agentWrite, reduced],
  );

  /** Runs one model (or scripted) tool call against the desk. */
  const runTool = useCallback(
    async (name: string, rawInput: unknown, callId: string): Promise<DeskToolOutput> => {
      const signal = (turn.current ??= new AbortController()).signal;
      let call;
      try {
        call = parseDeskTool(name, rawInput);
      } catch (e) {
        return { status: "error", message: e instanceof Error ? e.message.slice(0, 200) : "Invalid input." };
      }
      if (call.name === "set_control") {
        const { value, clamped } = clampDesk(call.input.id, call.input.value);
        const ok = await agentWrite(call.input.id, value, callId, signal);
        return ok
          ? { status: "applied", id: call.input.id, value, clamped }
          : { status: "skipped", id: call.input.id, reason: "you were holding it", heldAt: deskRef.current.values[call.input.id] };
      }
      if (call.name === "sweep") {
        const { value, clamped } = clampDesk(call.input.id, call.input.to);
        const ms = Math.min(6000, Math.max(200, call.input.ms ?? 2000));
        const ok = await sweep(call.input.id, value, ms, callId, signal);
        return ok
          ? { status: "applied", id: call.input.id, value, clamped }
          : { status: "skipped", id: call.input.id, reason: "you were holding it", heldAt: deskRef.current.values[call.input.id] };
      }
      const scene = SCENES[call.input.name as keyof typeof SCENES];
      const entries = Object.entries(scene.values) as [DeskKey, number][];
      const results = await Promise.all(entries.map(([k, v]) => sweep(k, v, 1400, callId, signal).then((ok) => [k, ok] as const)));
      const skipped = results.filter(([, ok]) => !ok).map(([k]) => k);
      const applied = Object.fromEntries(entries.filter(([k]) => !skipped.includes(k)));
      return skipped.length
        ? { status: "skipped", id: skipped.join(","), reason: "you were holding it", heldAt: deskRef.current.values[skipped[0]], skipped, applied }
        : { status: "applied", applied };
    },
    [agentWrite, sweep],
  );

  /* ------------------------------------------------------------------ chat */

  const chatRef = useRef<{ addToolOutput: (o: { tool: string; toolCallId: string; output: unknown }) => unknown } | null>(null);
  const chat = useChat({
    transport: new DefaultChatTransport({ api: "/api/lab/desk-chat", body: () => ({ panel: deskRef.current.values }) }),
    sendAutomaticallyWhen: ({ messages }) => {
      if (!liveChat) return false;
      if (!lastAssistantMessageIsCompleteWithToolCalls({ messages })) return false;
      const last = messages[messages.length - 1];
      return last.parts.filter((p) => p.type === "step-start").length < MAX_AUTO_STEPS;
    },
    onToolCall: ({ toolCall }) => {
      if (toolCall.dynamic) return;
      void runTool(toolCall.toolName, toolCall.input, toolCall.toolCallId).then((output) =>
        chatRef.current?.addToolOutput({ tool: toolCall.toolName, toolCallId: toolCall.toolCallId, output }),
      );
    },
  });
  chatRef.current = chat as unknown as typeof chatRef.current;

  const [demo, setDemo] = useState<Item[]>([]);
  const [demoRunning, setDemoRunning] = useState(false);
  const [draft, setDraft] = useState("");
  const userCount = chat.messages.filter((m) => m.role === "user").length;
  const scriptedUserCount = demo.filter((i) => i.kind === "text" && i.role === "user").length;
  const shownCount = userCount + scriptedUserCount;
  const capped = userCount >= MAX_USER_MESSAGES;
  const busy = chat.status === "submitted" || chat.status === "streaming" || demoRunning;

  const sendText = (text: string) => {
    const t = text.trim();
    if (!liveChat || !t || busy || capped) return;
    turn.current = new AbortController();
    setDraft("");
    void chat.sendMessage({ text: t });
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    sendText(draft);
  };
  const stopAll = () => {
    turn.current?.abort();
    turn.current = null;
    void chat.stop();
  };

  /** Scripted run: the same tools and the same bridge, with no model call. */
  const playDemo = async () => {
    if (busy) return;
    turn.current = new AbortController();
    setDemoRunning(true);
    const run = Date.now().toString(36);
    const items: Item[] = [{ kind: "text", id: `${run}-u`, role: "user", text: "Make it calmer and slower, ease it to the right, then sweep the specular all the way up." }];
    setDemo([...items]);
    const script: [string, Record<string, unknown>][] = [
      ["set_control", { id: "blobs", value: 6 }],
      ["sweep", { id: "speed", to: 0.4, ms: 1600 }],
      ["set_control", { id: "anchor", value: 0.5 }],
      ["sweep", { id: "specular", to: 2, ms: 7000 }],
    ];
    let skippedAny = false;
    for (const [i, [name, input]] of script.entries()) {
      await wait(650);
      const t: ToolView = { kind: "tool", id: `demo-${run}-${i}`, name, input, state: "running" };
      items.push(t);
      setDemo([...items]);
      const output = await runTool(name, input, t.id);
      if (output.status === "skipped") skippedAny = true;
      items[items.length - 1] = { ...t, state: "done", output };
      setDemo([...items]);
    }
    items.push({
      kind: "text",
      id: `${run}-a`,
      role: "assistant",
      text: skippedAny ? "Done. You took Specular, so I left it where you put it." : "Done: calmer, slower, a little to the right, specular up.",
    });
    setDemo([...items]);
    setDemoRunning(false);
    turn.current = null;
  };

  const items = [...fromChat(chat.messages), ...demo];
  const owned = touchedKeys(desk);

  // Mark the imported panel's cells (they are `li[data-control]` inside ControlPanel) with agent and hold state.
  const panelsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = panelsRef.current?.parentElement;
    if (!root) return;
    root.querySelectorAll<HTMLElement>("[data-control]").forEach((el) => {
      const k = el.dataset.control;
      if (!isDeskKey(k)) return;
      el.toggleAttribute("data-agent-owned", !!desk.touched[k]);
      el.toggleAttribute("data-human-held", heldKey === k);
      if (pulse[k]) el.dataset.pulse = pulse[k];
    });
  });

  const transcriptEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [items.length, reduced]);

  const recentLog = desk.log.slice(-6).reverse();

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* ---------------------------------------------------------- chat */}
      <section
        aria-label={liveChat ? "Agent chat" : "Scripted replay"}
        className={`reading-surface flex flex-col border border-line ${items.length === 0 ? "self-start" : "min-h-[560px]"}`}
        data-agent-hidden
        data-agent-empty={items.length === 0 ? "" : undefined}
      >
        <header className="flex h-10 items-center justify-between border-b border-line px-3">
          <span className="mono text-[11px] uppercase tracking-[0.16em] text-muted-strong">{liveChat ? "Agent" : "Scripted replay"}</span>
          {liveChat && <span className="mono text-[11px] text-muted" aria-live="polite" data-message-count={shownCount}>
            {shownCount}/{MAX_USER_MESSAGES} messages
          </span>}
        </header>
        <div className={`${items.length === 0 ? "" : "flex-1"} space-y-3 overflow-y-auto p-3`} role="log" aria-label="Transcript" aria-live="polite" data-transcript>
          {liveChat && items.length === 0 && (
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-muted">Grab a knob while it’s moving and the agent backs off.</p>
              <ul className="flex flex-col gap-2" data-example-prompts>
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <li key={prompt}>
                    <button
                      type="button"
                      className="desk-btn w-full text-left"
                      data-example-prompt={prompt}
                      disabled={busy || capped}
                      onClick={() => sendText(prompt)}
                    >
                      {prompt}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {items.map((it) =>
            it.kind === "tool" ? (
              <ToolChip key={it.id} t={it} />
            ) : (
              <p
                key={it.id}
                className={`text-[13.5px] leading-relaxed ${it.role === "user" ? "ml-auto max-w-[85%] border border-line-strong bg-surface-2 px-3 py-2 text-foreground" : "text-muted-strong"}`}
              >
                {it.text}
              </p>
            ),
          )}
          {chat.error && (
            <div role="alert" className="border border-line-strong bg-surface-2 p-3 text-[13px] text-foreground">
              {readableError(chat.error)}{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => chat.clearError()}>
                Dismiss
              </button>
            </div>
          )}
          <div ref={transcriptEnd} />
        </div>
        {liveChat ? <form onSubmit={send} className="flex gap-2 border-t border-line p-3">
          <label htmlFor="desk-prompt" className="sr-only">
            Tell the desk what to change
          </label>
          <input
            id="desk-prompt"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={capped}
            maxLength={400}
            placeholder={capped ? "Session limit reached. The knobs still work." : "Tell the desk what to change"}
            className="min-w-0 flex-1 border border-line-strong bg-surface px-3 py-2 text-[13.5px] text-foreground placeholder:text-muted"
          />
          {busy ? (
            <button type="button" className="desk-btn" onClick={stopAll}>
              Stop
            </button>
          ) : (
            <button type="submit" className="desk-btn" data-primary disabled={!draft.trim() || capped}>
              Send
            </button>
          )}
        </form> : (
          <div className="flex flex-wrap items-center gap-3 border-t border-line p-3">
            <button type="button" className="desk-btn" data-primary onClick={() => demoRunning ? stopAll() : void playDemo()}>
              {demoRunning ? "Stop replay" : "Replay scripted run"}
            </button>
            <span className="text-[13px] text-muted">Live AI chat is available in the private preview.</span>
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------- desk */}
      <section aria-label="Mixing desk" className="flex flex-col gap-4">
        <div className="relative h-60 overflow-hidden border border-line-strong sm:h-72">
          <ChromeField
            className="h-full w-full"
            pointer={false}
            blobs={desk.values.blobs}
            viscosity={desk.values.viscosity}
            speed={desk.values.speed}
            specular={desk.values.specular}
            dispersion={desk.values.dispersion}
            anchor={desk.values.anchor}
            mark={desk.values.mark}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="desk-btn" data-primary disabled={!owned.length} onClick={() => dispatch({ type: "undoAgent" })}>
            Undo agent{owned.length ? ` (${owned.length})` : ""}
          </button>
          <button type="button" className="desk-btn" disabled={!owned.length} onClick={() => dispatch({ type: "accept" })}>
            Keep agent changes
          </button>
          {liveChat && <button type="button" className="desk-btn" disabled={busy} onClick={() => void playDemo()}>
            Replay scripted run
          </button>}
          <span className="mono ml-auto text-[11.5px] text-muted-strong" aria-live="polite" data-owned>
            {heldKey ? `You have ${DESK_SPECS[heldKey].label}` : owned.length ? `Agent moved: ${owned.map((k) => DESK_SPECS[k].label).join(", ")}` : "Nothing pending"}
          </span>
        </div>

        <div
          ref={panelsRef}
          data-agent-hidden
          data-desk-panels
          className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
          onPointerDownCapture={(e) => e.button === 0 && grab(e.target)}
        >
          <ControlPanel title="Knobs" controls={KNOBS} values={desk.values} onChange={onPanel} variant="hardware" compact />
          <ControlPanel title="Faders" controls={FADERS} values={desk.values} onChange={onPanel} compact />
        </div>

        <section aria-label="Exact values" className="border border-line bg-surface">
          <header className="flex h-9 items-center justify-between border-b border-line px-3">
            <span className="label-grid">Exact values</span>
            <span className="text-[11.5px] text-muted">Type a number, or let the agent set it</span>
          </header>
          <ul className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-4">
            {DESK_KEYS.map((k) => {
              const s = DESK_SPECS[k];
              return (
                <li
                  key={k}
                  data-exact={k}
                  data-agent-owned={desk.touched[k] ? "" : undefined}
                  data-pulse={pulse[k]}
                  className="relative flex flex-col gap-1"
                >
                  <label htmlFor={`exact-${k}`} className="text-[12px] text-muted-strong">
                    {s.label}
                  </label>
                  <NumberInput
                    value={desk.values[k]}
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    onValueChange={(v, details) => onExact(k, v, details)}
                  >
                    <NumberInputGroup className="flex h-8 items-stretch border border-line-strong bg-background">
                      <NumberInputDecrement aria-label={`Lower ${s.label}`} className="w-7 text-muted hover:text-foreground">
                        −
                      </NumberInputDecrement>
                      <NumberInputControl id={`exact-${k}`} aria-label={s.label} className="mono tabular w-full min-w-0 bg-transparent text-center text-[12.5px] text-foreground" />
                      <NumberInputIncrement aria-label={`Raise ${s.label}`} className="w-7 text-muted hover:text-foreground">
                        +
                      </NumberInputIncrement>
                    </NumberInputGroup>
                  </NumberInput>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-label="Edit log" className="border border-line bg-surface">
          <header className="flex h-9 items-center border-b border-line px-3">
            <span className="label-grid">Edit log</span>
          </header>
          <ol className="mono space-y-1 p-3 text-[11.5px]" data-edit-log>
            {recentLog.length === 0 && <li className="text-muted">No edits yet.</li>}
            {recentLog.map((e) => (
              <li key={e.id} className={e.status === "skipped" ? "text-foreground" : "text-muted-strong"} data-by={e.by} data-status={e.status}>
                <span className="inline-block w-12 text-muted">{e.by === "undo" ? "undo" : e.by === "agent" ? "agent" : "you"}</span>
                {DESK_SPECS[e.key].label} {formatNumber(DESK_SPECS[e.key], e.from)} → {formatNumber(DESK_SPECS[e.key], e.to)}
                {e.status === "skipped" && <span> · {e.note}</span>}
              </li>
            ))}
          </ol>
        </section>
      </section>
    </div>
  );
}

function readableError(e: Error): string {
  const m = e.message || "";
  try {
    const j = JSON.parse(m) as { error?: string };
    if (j.error) return j.error;
  } catch {}
  if (/oidc|gateway|auth/i.test(m)) return "The agent can't reach AI Gateway from here. The knobs still work.";
  return m.length < 200 && m ? m : "The agent hit an error. The knobs still work.";
}
