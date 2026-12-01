"use client";

import { useState, type ReactNode } from "react";
import type { EveInteractionPart, EveMessage, EveMessagePart, EveToolPart } from "eve/react";
import { Icon, type IconName } from "./icons";
import { RichText } from "./rich-text";
import { GenUiPart } from "./genui";
import { isGenUi } from "@/lib/genui";
import { attachmentDisplayUrl, formatBytes } from "@/lib/attachments";

export type Answer = { interactionId: string; optionId?: string; text?: string };
export type RespondFn = (answers: readonly Answer[]) => void;
type Interaction = NonNullable<EveToolPart["interaction"]>;

/* ---------------------------------------------------------------- helpers */

export function textOf(message: { parts: readonly EveMessagePart[] }): string {
  return message.parts
    .filter((p): p is Extract<EveMessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("");
}

export function toolIcon(part: Pick<EveToolPart, "name" | "kind">): IconName {
  const n = part.name.toLowerCase();
  if (part.kind === "agent" || n === "agent") return "node";
  if (n.includes("workflow")) return "flow";
  if (n.startsWith("memory")) return "memory";
  if (n.includes("execute") || n === "bash") return "terminal";
  if (n.includes("file")) return "file";
  if (n.includes("web") || n.includes("search") || n.includes("fetch")) return "globe";
  if (n.includes("vgpu")) return "cube";
  if (part.kind === "skill") return "spark";
  return "bolt";
}

const STATE_LABEL: Record<string, string> = {
  streaming: "Preparing",
  requested: "Queued",
  approval: "Needs approval",
  running: "Running",
  blocked: "Waiting",
  completed: "Done",
  failed: "Failed",
  rejected: "Declined",
  cancelled: "Cancelled",
};

export function stateLabel(state: string): string {
  return STATE_LABEL[state] ?? state;
}

function isLive(state: string) {
  return state === "streaming" || state === "requested" || state === "running" || state === "blocked";
}

function StateMark({ state }: { state: string }) {
  if (state === "completed") return <Icon name="check" size={12} className="text-foreground" />;
  if (state === "failed" || state === "rejected" || state === "cancelled")
    return <Icon name="x" size={12} className="text-muted" />;
  if (state === "approval")
    return <span className="h-1.5 w-1.5 rounded-full bg-accent pulse" aria-hidden="true" />;
  return <span className="h-1.5 w-1.5 rounded-full bg-muted pulse" aria-hidden="true" />;
}

function preview(value: unknown, max = 2400): string {
  if (value === undefined) return "";
  let s: string;
  try {
    s = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  } catch {
    s = String(value);
  }
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more chars)` : s;
}

/** One-line summary of a tool call's input, e.g. `key: "offers"`. */
function inputSummary(part: EveToolPart): string {
  if (part.state === "streaming") return part.inputText.slice(0, 120);
  const input = part.input as Record<string, unknown> | undefined;
  if (!input || typeof input !== "object") return "";
  const first = Object.entries(input).find(([, v]) => typeof v === "string" || typeof v === "number");
  if (!first) return "";
  const v = String(first[1]).replace(/\s+/g, " ");
  return `${first[0]}: ${v.length > 80 ? `${v.slice(0, 79)}…` : v}`;
}

/* ------------------------------------------------------------ message list */

/**
 * Pure presentation of an eve conversation. Takes the hook's `messages` and a
 * `respond` callback, so it renders the same for live chats and the /design
 * fixtures.
 */
export function Transcript({
  messages,
  respond,
  onReply,
  busy,
  disabled,
}: {
  messages: readonly EveMessage[];
  respond: RespondFn;
  /** Sends a quick-reply answer (generative UI choice cards) as the next message. */
  onReply?: (text: string) => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <ol className="flex flex-col gap-8">
      {messages.map((m, i) => (
        <li key={m.id} className="rise">
          {m.role === "user" ? (
            <UserMessage message={m} />
          ) : (
            <AssistantMessage
              message={m}
              respond={respond}
              onReply={onReply}
              answeredWith={nextUserText(messages, i)}
              busy={busy}
              disabled={disabled}
              streaming={!!busy && i === messages.length - 1}
            />
          )}
        </li>
      ))}
    </ol>
  );
}

/** Text of the first user message after index `i`, if the person has replied. */
export function nextUserText(messages: readonly EveMessage[], i: number): string | undefined {
  for (let j = i + 1; j < messages.length; j++) {
    if (messages[j].role === "user") return textOf(messages[j]).trim();
  }
  return undefined;
}

type FilePart = Extract<EveMessagePart, { type: "file" }>;

/** Viewable URL for a sent file: our attachment route or an inline image. */
export function fileViewUrl(f: Pick<FilePart, "url" | "mediaType">): string | null {
  const app = attachmentDisplayUrl(f.url);
  if (app) return app;
  if (f.url && /^data:image\/(png|jpeg|gif|webp);base64,/.test(f.url)) return f.url;
  return null;
}

function SentFiles({ files }: { files: FilePart[] }) {
  return (
    <div className="flex max-w-[min(85%,560px)] flex-wrap justify-end gap-2">
      {files.map((f, i) => {
        const url = fileViewUrl(f);
        const name = f.filename ?? f.mediaType;
        if (url && f.mediaType.startsWith("image/")) {
          return (
            <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="block border border-line-strong bg-surface-2" title={name}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={name} loading="lazy" className="block h-28 w-auto max-w-[220px] object-cover" />
            </a>
          );
        }
        const body = (
          <>
            <Icon name="file" size={13} className="text-muted-strong" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[12.5px] text-foreground">{name}</span>
              <span className="mono text-[10px] text-faint">
                {f.mediaType === "application/pdf" ? "PDF" : (f.mediaType.split("/")[1] ?? "file").toUpperCase()}
                {f.size ? ` · ${formatBytes(f.size)}` : ""}
              </span>
            </span>
          </>
        );
        return url ? (
          <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="flex max-w-[260px] items-center gap-2 border border-line-strong bg-surface-2 px-3 py-2 hover:border-foreground/50">
            {body}
          </a>
        ) : (
          <span key={i} className="flex max-w-[260px] items-center gap-2 border border-line-strong bg-surface-2 px-3 py-2">
            {body}
          </span>
        );
      })}
    </div>
  );
}

function UserMessage({ message }: { message: EveMessage }) {
  if (typeof window !== "undefined") console.log("DEBUGPARTS", JSON.stringify(message.parts.filter((p) => p.type === "file")));
  const files = message.parts.filter((p): p is FilePart => p.type === "file");
  const text = textOf(message);
  const pending = message.metadata?.status === "submitted";
  const failed = message.metadata?.status === "failed";
  return (
    <div className={`flex flex-col items-end gap-1.5 ${pending ? "opacity-70" : ""}`}>
      {files.length > 0 && <SentFiles files={files} />}
      {text && (
        <div className="max-w-[min(85%,560px)] border border-line-strong bg-surface-2 px-4 py-3 text-[15px] leading-relaxed text-foreground whitespace-pre-wrap">
          {text}
        </div>
      )}
      <span className="label">{failed ? "Not sent" : pending ? "Sending…" : "You"}</span>
    </div>
  );
}

function AssistantMessage({
  message,
  respond,
  onReply,
  answeredWith,
  busy,
  streaming,
  disabled,
}: {
  message: EveMessage;
  respond: RespondFn;
  onReply?: (text: string) => void;
  answeredWith?: string;
  busy?: boolean;
  streaming: boolean;
  disabled?: boolean;
}) {
  const tools = message.parts.filter((p): p is EveToolPart => p.type === "tool" && !p.hidden);
  const childrenOf = new Map<string, EveToolPart[]>();
  for (const t of tools) {
    if (t.parentCallId) {
      const list = childrenOf.get(t.parentCallId) ?? [];
      list.push(t);
      childrenOf.set(t.parentCallId, list);
    }
  }
  const lastTextIndex = message.parts.map((p) => p.type).lastIndexOf("text");
  const renderable = message.parts.some(
    (p) => (p.type === "text" || p.type === "reasoning" ? p.text.length > 0 : p.type !== "file" && !(p.type === "tool" && p.hidden)),
  );
  if (!renderable && !streaming) return null;

  return (
    <div className="flex gap-4">
      <div className="flex flex-col items-center pt-0.5">
        <span className="grid h-7 w-7 place-items-center border border-line-strong bg-surface">
          <span className={`h-1.5 w-1.5 rounded-full bg-accent ${streaming ? "pulse" : ""}`} />
        </span>
        <span className="mt-2 w-px flex-1 bg-line" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 pb-1">
        <span className="label pt-1.5">Maestro</span>
        {message.parts.map((part, i) => {
          if (part.type === "text") {
            if (!part.text) return null;
            return (
              <RichText
                key={part.id ?? i}
                text={part.text}
                streaming={streaming && i === lastTextIndex && part.state === "streaming"}
              />
            );
          }
          if (part.type === "reasoning") return <Reasoning key={part.id ?? i} text={part.text} live={part.state === "streaming"} />;
          if (part.type === "tool") {
            if (part.hidden || part.parentCallId) return null;
            const card = (
              <ToolCall
                key={part.callId}
                part={part}
                steps={childrenOf.get(part.callId)}
                respond={respond}
                disabled={disabled}
              />
            );
            if (isGenUi(part.name) && !part.interaction) {
              return (
                <GenUiPart
                  key={part.callId}
                  part={part}
                  onReply={onReply}
                  answeredWith={answeredWith}
                  busy={busy || disabled}
                  fallback={card}
                />
              );
            }
            return card;
          }
          if (part.type === "interaction")
            return <InteractionCard key={part.interactionId} interaction={part} respond={respond} disabled={disabled} />;
          return null;
        })}
        {streaming && message.parts.length === 0 && <ThinkingRow />}
      </div>
    </div>
  );
}

export function ThinkingRow({ label = "Assembling context" }: { label?: string }) {
  return (
    <div className="sweep flex items-center gap-3 border-b border-line pb-2 text-sm text-muted">
      <span className="h-1.5 w-1.5 rounded-full bg-accent pulse" />
      {label}…
    </div>
  );
}

function Reasoning({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className="border-l border-line-strong pl-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-xs text-muted hover:text-foreground"
        aria-expanded={open}
      >
        <Icon name="chevron" size={12} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        {live ? <span className="pulse">Thinking</span> : "Thought process"}
      </button>
      {open && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

/* --------------------------------------------------------------- tool card */

export function ToolCall({
  part,
  steps,
  respond,
  disabled,
}: {
  part: EveToolPart;
  steps?: EveToolPart[];
  respond: RespondFn;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const live = isLive(part.state);
  const isAgent = part.kind === "agent" || part.name === "agent";
  const isRun = (steps?.length ?? 0) > 0 || part.name.toLowerCase().includes("workflow");
  const pendingApproval =
    part.interaction && part.interaction.status === "open" && part.interaction.request.kind !== "sign-in"
      ? part.interaction
      : undefined;
  const summary = inputSummary(part);
  const done = steps?.filter((s) => s.state === "completed").length ?? 0;

  return (
    <div className="flex flex-col gap-2">
      <div className={`border bg-surface ${pendingApproval ? "border-foreground/50" : "border-line"}`}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${live ? "sweep" : ""}`}
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center border border-line bg-surface-2 text-muted-strong">
            <Icon name={toolIcon(part)} size={14} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-2 text-[13px] text-foreground">
              <span className="truncate">
                {isAgent ? `Delegated · ${part.label}` : isRun ? `Run · ${part.label}` : part.label}
              </span>
              {isRun && steps && steps.length > 0 && (
                <span className="mono shrink-0 text-[10px] text-faint">
                  {done}/{steps.length} steps
                </span>
              )}
            </span>
            {summary && <span className="mono truncate text-[11px] text-faint">{summary}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <StateMark state={part.state} />
            <span className="label hidden sm:inline">{stateLabel(part.state)}</span>
            <Icon name="chevron" size={12} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
          </span>
        </button>

        {steps && steps.length > 0 && (
          <ol className="border-t border-line px-3 py-2">
            {steps.map((s, i) => (
              <li key={s.callId} className="relative flex items-center gap-3 py-1.5 pl-1">
                {i < steps.length - 1 && <span className="absolute left-[9px] top-6 h-[calc(100%-12px)] w-px bg-line" />}
                <span className="grid h-[18px] w-[18px] shrink-0 place-items-center border border-line bg-surface-2">
                  <StateMark state={s.state} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-strong">{s.label}</span>
                <span className="label">{stateLabel(s.state)}</span>
              </li>
            ))}
          </ol>
        )}

        {open && (
          <div className="grid gap-px border-t border-line bg-line sm:grid-cols-2">
            <Pane title="Input">{part.state === "streaming" ? part.inputText : preview(part.input) || "—"}</Pane>
            <Pane title={part.error ? "Error" : "Output"}>
              {part.error
                ? `${part.error.message}${part.error.hint ? `\n\n${part.error.hint}` : ""}`
                : preview(part.output) || (live ? "…" : "—")}
            </Pane>
          </div>
        )}
      </div>
      {pendingApproval && (
        <ApprovalCard interaction={pendingApproval} part={part} respond={respond} disabled={disabled} />
      )}
      {part.interaction && part.interaction.status === "settled" && part.interaction.request.kind === "approval" && (
        <SettledNote interaction={part.interaction} />
      )}
    </div>
  );
}

function Pane({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 bg-surface-2/60 p-3">
      <span className="label mb-1.5 block">{title}</span>
      <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-muted-strong">
        {children}
      </pre>
    </div>
  );
}

function SettledNote({ interaction }: { interaction: Interaction }) {
  const accepted = interaction.outcome === "accepted";
  const chosen = interaction.request.options?.find((o) => o.id === interaction.answer?.optionId)?.label;
  return (
    <p className="flex items-center gap-2 pl-1 text-xs text-muted">
      <Icon name={accepted ? "check" : "x"} size={12} />
      {accepted ? "You approved this" : interaction.outcome === "declined" ? "You declined this" : `Approval ${interaction.outcome ?? "closed"}`}
      {chosen ? ` · ${chosen}` : ""}
    </p>
  );
}

/* ------------------------------------------------------------ approval card */

/**
 * First-class human-in-the-loop card. Approval is a hard stop: nothing runs
 * until the operator picks an option. Options come from eve (with style
 * hints); free text is offered when the request allows it.
 */
export function ApprovalCard({
  interaction,
  part,
  respond,
  disabled,
}: {
  interaction: Interaction;
  part?: Pick<EveToolPart, "label" | "name" | "input">;
  respond: RespondFn;
  disabled?: boolean;
}) {
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const req = interaction.request;
  const options = req.options?.length
    ? req.options
    : [
        { id: "approve", label: "Approve", style: "primary" as const },
        { id: "deny", label: "Deny", style: "danger" as const },
      ];
  const submitted = sent !== null || interaction.answer !== undefined;
  const callInput = part?.input ?? interaction.call?.input;
  const isApproval = req.kind === "approval";

  return (
    <section
      id={`ix-${interaction.interactionId}`}
      aria-label={req.title ?? (isApproval ? "Approval required" : "Question")}
      className="attention scroll-mt-24 border border-foreground bg-surface"
    >
      <header className="flex items-center gap-2.5 border-b border-line-strong bg-surface-2 px-4 py-2.5">
        <Icon name={isApproval ? "shield" : "spark"} size={14} className="text-foreground" />
        <span className="label-legible !text-foreground">
          {isApproval ? "Your approval is needed" : "Maestro has a question"}
        </span>
        <span className="ml-auto label">{submitted ? "Answer sent" : "Paused"}</span>
      </header>
      <div className="flex flex-col gap-3 px-4 py-4">
        {req.title && <p className="text-[15px] font-medium text-foreground">{req.title}</p>}
        <p className="text-sm leading-relaxed text-muted-strong">{req.prompt}</p>
        {callInput !== undefined && <CallInput input={callInput} />}
        {req.link && (
          <a
            href={req.link.url}
            target="_blank"
            rel="noreferrer noopener"
            className="text-sm text-foreground underline underline-offset-4"
          >
            {req.link.label ?? req.link.url}
          </a>
        )}
        {req.allowFreeform && (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            disabled={disabled || submitted}
            placeholder="Add a note or answer in your own words…"
            className="resize-none border border-line bg-transparent px-3 py-2 text-sm text-foreground outline-none placeholder:text-faint focus:border-foreground/60"
          />
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {options.map((o) => {
            const primary = o.style === "primary";
            const danger = o.style === "danger";
            return (
              <button
                key={o.id}
                type="button"
                disabled={disabled || submitted}
                title={o.description}
                onClick={() => {
                  setSent(o.id);
                  respond([{ interactionId: interaction.interactionId, optionId: o.id, ...(text.trim() ? { text: text.trim() } : {}) }]);
                }}
                className={`min-h-10 px-4 text-sm transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                  primary
                    ? "border border-foreground bg-foreground font-medium text-accent-ink hover:opacity-90"
                    : danger
                      ? "border border-line-strong text-foreground hover:border-foreground"
                      : "border border-line-strong text-muted-strong hover:text-foreground"
                } ${sent === o.id ? "ring-1 ring-foreground ring-offset-2 ring-offset-surface" : ""}`}
              >
                {o.label}
              </button>
            );
          })}
          {req.allowFreeform && !req.options?.length && (
            <button
              type="button"
              disabled={disabled || submitted || !text.trim()}
              onClick={() => {
                setSent("text");
                respond([{ interactionId: interaction.interactionId, text: text.trim() }]);
              }}
              className="min-h-10 border border-foreground bg-foreground px-4 text-sm font-medium text-accent-ink disabled:opacity-40"
            >
              Send answer
            </button>
          )}
          <span className="ml-auto hidden text-[11px] text-faint sm:inline">
            Nothing runs until you choose.
          </span>
        </div>
      </div>
    </section>
  );
}

/** Show what will run: code as code, anything else as JSON. */
function CallInput({ input }: { input: unknown }) {
  const rec = input && typeof input === "object" ? (input as Record<string, unknown>) : undefined;
  const code = typeof rec?.code === "string" ? rec.code : typeof rec?.command === "string" ? rec.command : undefined;
  const lang = typeof rec?.language === "string" ? rec.language : rec?.command ? "shell" : undefined;
  return (
    <div className="border border-line bg-surface-2">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="label">{code !== undefined ? `Will run${lang ? ` · ${lang}` : ""}` : "Arguments"}</span>
      </div>
      <pre className="mono max-h-56 overflow-auto p-3 text-[12px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
        {code ?? preview(input, 1600)}
      </pre>
    </div>
  );
}

/* ---------------------------------------------- non-call interactions card */

function InteractionCard({
  interaction,
  respond,
  disabled,
}: {
  interaction: EveInteractionPart;
  respond: RespondFn;
  disabled?: boolean;
}) {
  const req = interaction.request;
  if (req.kind === "sign-in") {
    const s = req.signIn;
    const name = s?.displayName ?? s?.name ?? "a service";
    if (interaction.status === "settled") {
      return (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Icon name="key" size={12} /> {name}: {interaction.outcome === "accepted" ? "connected" : interaction.outcome}
        </p>
      );
    }
    return (
      <section className="border border-line-strong bg-surface p-4">
        <div className="flex items-center gap-2.5">
          <Icon name="key" size={14} />
          <span className="text-sm text-foreground">Connect {name} to continue</span>
        </div>
        <p className="mt-2 text-sm text-muted">{s?.instructions ?? req.prompt}</p>
        {s?.userCode && <code className="mono mt-3 inline-block border border-line px-2 py-1 text-sm">{s.userCode}</code>}
        {s?.url && (
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-3 inline-flex min-h-10 items-center border border-foreground bg-foreground px-4 text-sm font-medium text-accent-ink"
          >
            Sign in
          </a>
        )}
      </section>
    );
  }
  if (interaction.status === "open") {
    return <ApprovalCard interaction={interaction} respond={respond} disabled={disabled} />;
  }
  return <SettledNote interaction={interaction} />;
}
