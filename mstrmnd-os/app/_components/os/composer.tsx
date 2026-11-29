"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { COMPOSER_FOCUS_EVENT, COMPOSER_PREFILL_EVENT } from "./chat-sessions";

export function Composer({
  onSend,
  onStop,
  canStop,
  busy,
  disabled,
  placeholder = "Give Maestro a goal…",
}: {
  onSend: (text: string) => void;
  onStop: () => void;
  canStop: boolean;
  busy: boolean;
  disabled?: boolean;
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
  const canSend = trimmed.length > 0 && !busy && !disabled;

  const submit = () => {
    if (!canSend) return;
    onSend(trimmed);
    setValue("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="group border border-line-strong bg-surface transition-colors focus-within:border-foreground/50"
      style={{ boxShadow: "0 0 0 6px var(--glow)" }}
    >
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
        <span className="hidden items-center gap-1.5 text-[11px] text-faint sm:flex">
          <span className="kbd">↵</span> send
          <span className="kbd ml-2">⇧↵</span> new line
          <span className="kbd ml-2">⌘K</span> commands
        </span>
        <span className="text-[11px] text-faint sm:hidden">
          {busy ? "Maestro is working" : "Maestro · alliance"}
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
          <button
            type="submit"
            disabled={!canSend}
            className="grid h-9 w-9 place-items-center border border-foreground bg-foreground text-accent-ink transition-opacity hover:opacity-90 disabled:border-line-strong disabled:bg-transparent disabled:text-faint"
            aria-label="Send"
          >
            <Icon name="arrow-up" />
          </button>
        )}
      </div>
    </form>
  );
}
