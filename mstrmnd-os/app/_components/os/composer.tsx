"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { ChromeButton } from "@/app/design-layer";
import { COMPOSER_FOCUS_EVENT, COMPOSER_PREFILL_EVENT } from "./chat-sessions";
import { AttachButton, AttachmentTray, type AttachmentsState, type SentFile } from "./attachments";

export function Composer({
  onSend,
  onStop,
  canStop,
  busy,
  disabled,
  attachments,
  modelNotice,
  noticeAction,
  placeholder = "Give Maestro a goal…",
}: {
  onSend: (text: string, files: SentFile[]) => void;
  onStop: () => void;
  canStop: boolean;
  busy: boolean;
  disabled?: boolean;
  /** Attachment tray state; omit to hide attaching. */
  attachments?: AttachmentsState;
  /** Shown above the tray when the current model can't read some attachments. */
  modelNotice?: string | null;
  /** One-click fix for the notice (e.g. switch to a model that can read the files). */
  noticeAction?: { label: string; onClick: () => void };
  placeholder?: string;
}) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const focus = () => ref.current?.focus();
    const prefill = (e: Event) => {
      const text = (e as CustomEvent<string>).detail ?? "";
      setValue(text);
      requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(text.length, text.length);
      });
    };
    window.addEventListener(COMPOSER_FOCUS_EVENT, focus);
    window.addEventListener(COMPOSER_PREFILL_EVENT, prefill);
    return () => {
      window.removeEventListener(COMPOSER_FOCUS_EVENT, focus);
      window.removeEventListener(COMPOSER_PREFILL_EVENT, prefill);
    };
  }, []);

  // Autosize up to ~8 lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  const trimmed = value.trim();
  const uploading = attachments?.uploading ?? false;
  const hasFiles = (attachments?.ready ?? 0) > 0;
  const canSend = (trimmed.length > 0 || hasFiles) && !uploading && !busy && !disabled;

  const submit = () => {
    if (!canSend) return;
    onSend(trimmed, attachments?.take() ?? []);
    setValue("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="group prism-edge border border-line-strong bg-surface transition-colors focus-within:border-foreground/50"
      style={{ boxShadow: "0 0 0 6px var(--glow)" }}
    >
      {modelNotice && (attachments?.items.length ?? 0) > 0 && (
        <p role="note" className="flex items-start gap-2 border-b border-line px-4 py-2 text-[12px] text-muted">
          <Icon name="shield" size={12} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{modelNotice}</span>
          {noticeAction && (
            <button type="button" onClick={noticeAction.onClick} className="label shrink-0 !text-foreground hover:underline" data-notice-action>
              {noticeAction.label}
            </button>
          )}
        </p>
      )}
      {attachments && <AttachmentTray state={attachments} />}
      <label htmlFor="maestro-composer" className="sr-only">
        Message Maestro
      </label>
      <textarea
        id="maestro-composer"
        ref={ref}
        rows={1}
        value={value}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        onPaste={(e) => {
          if (!attachments) return;
          const files = Array.from(e.clipboardData.files);
          if (files.length > 0) {
            e.preventDefault();
            attachments.add(files);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && canStop) {
            e.preventDefault();
            onStop();
          }
        }}
        placeholder={disabled ? "Restoring conversation…" : placeholder}
        className="block max-h-[220px] min-h-[52px] w-full resize-none bg-transparent px-4 pt-4 pb-2 text-base leading-relaxed text-foreground outline-none focus-visible:outline-none placeholder:text-faint disabled:opacity-50 sm:text-[15px]"
      />
      <div className="flex items-center justify-between gap-3 px-3 pb-3">
        {attachments && <AttachButton onFiles={attachments.add} disabled={disabled} />}
        <span className="mr-auto hidden items-center gap-1.5 text-[11px] text-faint sm:flex">
          <span className="kbd">↵</span> send
          <span className="kbd ml-2">⇧↵</span> new line
          <span className="kbd ml-2">⌘K</span> commands
        </span>
        <span className="mr-auto text-[11px] text-faint sm:hidden">
          {uploading ? "Uploading…" : busy ? "Maestro is working" : "Maestro · alliance"}
        </span>
        {canStop ? (
          <button
            type="button"
            onClick={onStop}
            className="flex h-9 items-center gap-2 border border-line-strong px-3 text-sm text-foreground hover:border-foreground"
            aria-label="Stop the current turn"
          >
            <Icon name="stop" size={12} />
            Stop
            <span className="kbd hidden sm:inline-flex">esc</span>
          </button>
        ) : (
          <ChromeButton
            type="submit"
            disabled={!canSend}
            className="grid h-9 w-9 place-items-center"
            aria-label="Send"
          >
            <Icon name="arrow-up" />
          </ChromeButton>
        )}
      </div>
    </form>
  );
}
