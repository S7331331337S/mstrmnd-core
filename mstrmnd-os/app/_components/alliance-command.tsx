"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { activeTurn } from "eve/events";
import { useEveAgent } from "eve/react";
import { AsciiMark } from "@/app/_components/ascii-mark";
import {
  isUnresumableSessionError,
  loadChatSession,
  saveChatSession,
  type SavedChatSession,
} from "@/lib/chat-session-store";

function textOf(message: {
  parts: readonly { type: string; text?: string }[];
}): string {
  return message.parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const noopSubscribe = () => () => {};

/**
 * Persisted Maestro chat. The saved session cursor lives in localStorage
 * (per user), so the conversation is restored from eve's durable session
 * after a remount — switching nav tabs, reloading, or the browser discarding
 * a background tab. We wait for hydration before creating the eve store,
 * because `useEveAgent` reads `initialSession` only once.
 */
export function AllianceCommand({ userId }: { userId: string }) {
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  // Bumped to remount a fresh store when a saved session can't be resumed.
  const [generation, setGeneration] = useState(0);

  if (!hydrated) return <ChatShell status="loading" />;
  return (
    <AllianceChat
      key={`${userId}:${generation}`}
      userId={userId}
      onUnresumable={() => {
        saveChatSession(browserStorage(), userId, undefined);
        setGeneration((g) => g + 1);
      }}
    />
  );
}

function ChatShell({ status }: { status: string }) {
  return (
    <section className="flex flex-col border border-line bg-surface">
      <div className="flex min-h-10 items-center justify-between border-b border-line px-4 py-2">
        <span className="label-grid">Command · Maestro</span>
        <span className="label">{status}</span>
      </div>
      <div className="h-[min(420px,55dvh)] sm:h-[420px]" />
    </section>
  );
}

function AllianceChat({
  userId,
  onUnresumable,
}: {
  userId: string;
  onUnresumable: () => void;
}) {
  // Lazy initializer: runs once, on the client (we render only after hydration).
  const [saved] = useState<SavedChatSession | null>(() =>
    loadChatSession(browserStorage(), userId),
  );
  const agent = useEveAgent({
    ...(saved ? { initialSession: saved, resume: true } : {}),
    onSessionChange: (session) => {
      saveChatSession(browserStorage(), userId, session);
    },
    onError: (error) => {
      // An expired/stranded/foreign session can't be replayed: drop the
      // pointer and start clean rather than leaving a dead chat on screen.
      if (saved && agent.messages.length === 0 && isUnresumableSessionError(error)) {
        onUnresumable();
      }
    },
  });
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  // eve 1.0: status is "idle" | "busy" | "resuming"; whether a turn can be
  // cancelled comes from the session view, not the status.
  const isBusy = agent.status !== "idle";
  const turnOpen = activeTurn(agent.view) !== undefined;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [agent.messages, agent.status]);

  // v27 session events: a subagent call opens a child session.
  const subagentEvents = agent.events.filter(
    (e) => e.type === "child.opened",
  ).length;

  return (
    <section className="flex flex-col border border-line bg-surface">
      <div className="flex min-h-10 flex-col justify-center gap-1 border-b border-line px-4 py-2 sm:h-10 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:py-0">
        <span className="label-grid">Command · Maestro</span>
        <span className="label flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isBusy ? "bg-accent pulse" : "bg-faint"
            }`}
          />
          {agent.status}
          {subagentEvents > 0 ? ` · ${subagentEvents} subagent events` : ""}
          {agent.messages.length > 0 && !isBusy && (
            <button
              type="button"
              onClick={() => agent.newSession()}
              className="label-grid ml-2 border border-line px-2 py-0.5 hover:text-foreground"
              title="Start a new conversation"
            >
              New chat
            </button>
          )}
        </span>
      </div>

      <div
        ref={scrollRef}
        className="flex h-[min(420px,55dvh)] flex-col gap-4 overflow-y-auto px-4 py-4 sm:h-[420px]"
      >
        {agent.messages.length === 0 && agent.status === "resuming" ? (
          <span className="label pulse">Restoring conversation…</span>
        ) : agent.messages.length === 0 ? (
          <div className="text-muted text-sm leading-relaxed">
            <AsciiMark className="mb-4 opacity-90" tagline="alliance standing by" />
            <p className="display-pixel text-foreground mb-2">The alliance is standing by.</p>
            <p>
              Give Maestro a goal. It assembles context from the Third-Mind,
              coordinates specialists, and executes. Try:
            </p>
            <ul className="mt-3 space-y-1 mono text-xs text-faint">
              <li>&rsaquo; Summarize how the MSTRMND alliance is organized.</li>
              <li>&rsaquo; What should I keep in the Third-Mind and why?</li>
            </ul>
          </div>
        ) : (
          agent.messages.map((message) => {
            const body = textOf(message);
            const isUser = message.role === "user";
            return (
              <div key={message.id} className="flex flex-col gap-1">
                <span className="label">
                  {isUser ? "Operator" : "Maestro"}
                </span>
                <div
                  className={`text-sm leading-relaxed whitespace-pre-wrap ${
                    isUser ? "text-muted" : "text-foreground"
                  }`}
                >
                  {body || (
                    <span className="text-faint mono text-xs">…</span>
                  )}
                </div>
              </div>
            );
          })
        )}
        {agent.status === "busy" && (
          <span className="label pulse">Maestro is responding…</span>
        )}
        {agent.error && (
          <span className="label text-foreground">
            Error: {agent.error.message || "unknown"}
          </span>
        )}
      </div>

      <form
        className="flex items-center gap-2 border-t border-line p-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = input.trim();
          if (value.length === 0 || isBusy) return;
          setInput("");
          void agent.send(value);
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={isBusy}
          placeholder="Direct the alliance…"
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-faint disabled:opacity-50 sm:text-sm"
        />
        {turnOpen ? (
          <button
            type="button"
            onClick={() => void agent.cancel()}
            className="label-grid min-h-10 border border-line-strong px-3 py-1.5 hover:text-foreground"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={input.trim().length === 0}
            className="label-grid min-h-10 border border-line-strong px-3 py-1.5 text-foreground hover:bg-surface-2 disabled:opacity-40"
          >
            Send
          </button>
        )}
      </form>
    </section>
  );
}
