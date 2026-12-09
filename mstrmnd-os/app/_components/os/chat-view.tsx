"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { EveMessage, EveToolPart } from "eve/react";
import { Icon } from "./icons";
import { Composer } from "./composer";
import { EmptyState } from "./empty-state";
import { ChromeField } from "./chrome-field";
import { ActivityPanel, type GatewayInfo } from "./activity-panel";
import { ArtifactPanel } from "./artifact-panel";
import { ThinkingRow, Transcript, type RespondFn } from "./transcript";
import { useAttachments, type SentFile, type Uploader } from "./attachments";
import { trackOs } from "./analytics";
import { canRead, modelCaps, needFor } from "@/lib/model-capabilities";
import { ModelSwitcher } from "./model-switcher";
import { FEATURED_MODELS } from "@/lib/models/catalog";
import type { CatalogState } from "./use-model-catalog";
import type { ModelPref } from "@/lib/chat-model-prefs";

export interface ChatViewProps {
  title: string;
  messages: readonly EveMessage[];
  status: "idle" | "busy" | "resuming" | string;
  error?: { message?: string } | null;
  turnOpen: boolean;
  subagentEvents: number;
  provider: string;
  firstName: string;
  onSend: (text: string, files: SentFile[]) => void;
  onStop: () => void;
  onNewChat: () => void;
  respond: RespondFn;
  /** AI Gateway model / usage telemetry for the Activity panel. */
  gateway?: GatewayInfo;
  /** Attachment uploader (defaults to POST /api/attachments); null hides attaching. */
  uploader?: Uploader | null;
  /** Eve session id, when the chat has one — threads the artifacts panel to this session. */
  sessionId?: string;
  /** Static fixtures (design route): disables the composer side effects. */
  banner?: ReactNode;
  /** The per-chat model picker; omit to hide it (design fixtures, classic). */
  modelControl?: {
    catalog: CatalogState;
    pref: ModelPref;
    defaultModel: string;
    onChange: (pref: ModelPref) => void;
  };
}

/**
 * The command center: transcript in a calm reading column, composer docked
 * at the bottom, and a live activity inspector on wide screens (a sheet on
 * smaller ones). Pure view: AllianceCommand wires it to eve.
 */
export function ChatView(props: ChatViewProps) {
  const { messages, status, error, turnOpen, onSend, onStop, respond } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState(false);
  const [artifactsOpen, setArtifactsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const attachments = useAttachments(props.uploader ?? undefined);
  const canAttach = props.uploader !== null;
  // What the next message will use: the person's pick, else the configured default.
  const primary = props.gateway?.primary ?? props.gateway?.lastModel;
  const need = needFor(attachments.items.map((a) => a.mediaType));
  const unreadable = Boolean(primary) && !canRead(modelCaps(primary), need);
  const modelNotice = unreadable
    ? `${primary} can't read ${need.pdfs && need.images ? "images or PDFs" : need.pdfs ? "PDFs" : "images"}; Maestro will see the file name only.`
    : null;
  // Auto-route: the first model in the chain (or featured list) that can read what's attached.
  const mc = props.modelControl;
  const routeTo =
    unreadable && mc?.catalog.status === "ready"
      ? [mc.defaultModel, ...mc.catalog.data.fallbacks, ...FEATURED_MODELS]
          .map((id) => mc.catalog.status === "ready" ? mc.catalog.data.models.find((m) => m.id === id) : undefined)
          .find((m) => m && canRead({ images: m.vision, pdfs: m.files }, need))
      : undefined;
  const noticeAction =
    routeTo && mc
      ? { label: `Switch to ${routeTo.name}`, onClick: () => mc.onChange({ model: routeTo.id === mc.defaultModel ? undefined : routeTo.id, params: {} }) }
      : undefined;
  const busy = status !== "idle";
  const resuming = status === "resuming";
  const empty = messages.length === 0;

  const pending = messages
    .flatMap((m) => m.parts.filter((p): p is EveToolPart => p.type === "tool"))
    .filter((c) => c.interaction?.status === "open" && c.interaction.request.kind !== "sign-in");

  // Stick to the bottom while new content streams, unless the reader scrolled up.
  const pinned = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current && messages.length > 0) el.scrollTo({ top: el.scrollHeight });
  }, [messages, status]);

  const lastIsUser = messages.length > 0 && messages[messages.length - 1].role === "user";

  return (
    <div className="flex h-full min-h-0">
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragOver={(e) => {
          if (!canAttach || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setDragging(false);
        }}
        onDrop={(e) => {
          if (!canAttach || e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          setDragging(false);
          attachments.add(e.dataTransfer.files);
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center border border-dashed border-foreground/60 bg-background/80 backdrop-blur-sm" data-shot="dropzone">
            <div className="flex flex-col items-center gap-2 text-center">
              <Icon name="paperclip" size={20} />
              <span className="text-sm text-foreground">Drop to attach</span>
              <span className="label">Images · PDFs · Text, CSV, Markdown</span>
            </div>
          </div>
        )}
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6 lg:h-14">
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">
            {empty ? "New conversation" : props.title || "Conversation"}
          </span>
          {mc && (
            <ModelSwitcher
              catalog={mc.catalog}
              pref={mc.pref}
              defaultModel={mc.defaultModel}
              need={need}
              disabled={busy}
              onChange={mc.onChange}
            />
          )}
          <span className="label flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${busy ? "bg-accent pulse" : "bg-faint"}`} />
            {resuming ? "restoring" : status}
          </span>
          <button
            type="button"
            onClick={() => {
              // Wide screens: the right aside swaps to the artifacts panel.
              // Narrow screens: the panel opens as a sheet (same as activity).
              if (artifactsOpen) {
                setArtifactsOpen(false);
                setSheet(false);
              } else {
                setArtifactsOpen(true);
                setSheet(true);
              }
            }}
            className="flex h-8 items-center gap-1.5 border border-line px-2.5 text-xs text-muted hover:text-foreground"
            aria-label="Show artifacts"
            aria-pressed={artifactsOpen}
            title="Artifacts for this conversation"
          >
            <Icon name="file" size={13} />
            Artifacts
          </button>
          <button
            type="button"
            onClick={() => setSheet(true)}
            className="flex h-8 items-center gap-1.5 border border-line px-2.5 text-xs text-muted hover:text-foreground xl:hidden"
            aria-label="Show activity"
          >
            <Icon name="activity" size={13} />
            {pending.length > 0 ? `${pending.length} pending` : "Activity"}
          </button>
          {!empty && !busy && (
            <button
              type="button"
              onClick={props.onNewChat}
              className="hidden h-8 items-center gap-1.5 border border-line px-2.5 text-xs text-muted hover:text-foreground sm:flex"
              title="Start a new conversation (⇧⌘O)"
            >
              <Icon name="plus" size={13} /> New chat
            </button>
          )}
        </div>

        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {props.banner}
          <div className="mx-auto w-full max-w-[780px] px-4 py-6 sm:px-6 sm:py-10">
            {empty && resuming ? (
              <div className="flex flex-col gap-4 py-10">
                <ThinkingRow label="Restoring your conversation" />
                <div className="h-16 w-2/3 bg-surface-2/60" />
                <div className="ml-auto h-10 w-1/2 bg-surface-2/60" />
              </div>
            ) : empty ? (
              <div className="relative min-h-[28rem]">
                <ChromeField className="absolute inset-0 -z-10 opacity-40" pointer={false} anchor={0.6} blobs={7} speed={0.8} />
                <EmptyState firstName={props.firstName} provider={props.provider} />
              </div>
            ) : (
              <>
                <Transcript
                  messages={messages}
                  respond={respond}
                  onReply={(t) => {
                    trackOs("genui_reply");
                    pinned.current = true;
                    onSend(t, []);
                  }}
                  busy={status === "busy"}
                  disabled={resuming}
                />
                {status === "busy" && lastIsUser && (
                  <div className="mt-8 pl-11">
                    <ThinkingRow />
                  </div>
                )}
              </>
            )}
            {error && (
              <div role="alert" className="mt-6 flex items-start gap-3 border border-line-strong bg-surface-2 px-4 py-3 text-sm text-foreground">
                <Icon name="x" className="mt-0.5" />
                <span>
                  Something went wrong: {(error.message || "unknown error").replace(/\.+$/, "")}. Try again, or start a new chat.
                </span>
              </div>
            )}
          </div>
        </div>

        <div
          className="shrink-0 px-3 pt-2 sm:px-6"
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex w-full max-w-[780px] flex-col gap-2">
            {pending.length > 0 && (
              <a
                href={`#ix-${pending[0].interaction!.interactionId}`}
                className="pop flex items-center gap-2.5 border border-foreground bg-surface-2 px-3 py-2 text-[13px] text-foreground"
              >
                <Icon name="shield" size={14} />
                <span className="flex-1 truncate">
                  Maestro is paused for your approval: {pending[0].label}
                </span>
                <span className="label !text-foreground">Review ↑</span>
              </a>
            )}
            <Composer
              onSend={(t, files) => {
                // Sending pins the view so the reply streams into sight.
                pinned.current = true;
                onSend(t, files);
              }}
              attachments={canAttach ? attachments : undefined}
              modelNotice={modelNotice}
              noticeAction={noticeAction}
              onStop={onStop}
              canStop={turnOpen}
              busy={busy}
              disabled={resuming}
            />
          </div>
        </div>
      </div>

      <aside className="hidden w-[320px] shrink-0 border-l border-line bg-surface xl:block">
        {artifactsOpen ? (
          <ArtifactPanel sessionId={props.sessionId} onClose={() => setArtifactsOpen(false)} />
        ) : (
          <ActivityPanel
            messages={messages}
            status={status}
            provider={props.provider}
            subagentEvents={props.subagentEvents}
            gateway={props.gateway}
          />
        )}
      </aside>

      {sheet && (
        <div className="fixed inset-0 z-40 xl:hidden">
          <div
            className="absolute inset-0 scrim"
            onClick={() => {
              setSheet(false);
              setArtifactsOpen(false);
            }}
          />
          <aside className="sheet-in absolute inset-y-0 right-0 w-[88vw] max-w-[360px] border-l border-line bg-surface">
            <button
              type="button"
              onClick={() => {
                setSheet(false);
                setArtifactsOpen(false);
              }}
              className="absolute right-2 top-2.5 z-10 grid h-9 w-9 place-items-center text-muted hover:text-foreground"
              aria-label={artifactsOpen ? "Close artifacts" : "Close activity"}
            >
              <Icon name="close" />
            </button>
            {artifactsOpen ? (
              <ArtifactPanel sessionId={props.sessionId} onClose={() => { setArtifactsOpen(false); setSheet(false); }} />
            ) : (
              <ActivityPanel
                messages={messages}
                status={status}
                provider={props.provider}
                subagentEvents={props.subagentEvents}
                gateway={props.gateway}
              />
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
