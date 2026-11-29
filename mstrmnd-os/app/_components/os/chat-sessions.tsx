"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  loadChatIndex,
  loadChatSession,
  removeFromChatIndex,
  saveChatSession,
  upsertChatIndex,
  type ChatSessionIndexEntry,
} from "@/lib/chat-session-store";
import { trackOs } from "./analytics";

export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const noopSubscribe = () => () => {};
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

interface ChatSessionsValue {
  userId: string;
  hydrated: boolean;
  /** Recent conversations, most recent first (this browser only). */
  sessions: readonly ChatSessionIndexEntry[];
  /** The conversation the chat view is showing, once eve has an id for it. */
  activeId: string | undefined;
  /** Remount key for the chat view: bumps on switch / new chat. */
  chatKey: string;
  select: (sessionId: string, source?: string) => void;
  newChat: (source?: string) => void;
  /** Called by the chat view as the conversation progresses. */
  touch: (sessionId: string, title?: string) => void;
  /** Saved conversation could not be resumed: drop it and start clean. */
  forget: (sessionId: string | undefined) => void;
}

const Ctx = createContext<ChatSessionsValue | null>(null);

/**
 * Owns which Maestro conversation is on screen. The pointer to the current
 * session stays exactly where #95 put it (per-user localStorage key), so a
 * reload or tab switch resumes the same chat; this provider adds a short
 * recent-sessions index so the sidebar and ⌘K can switch between them.
 */
export function ChatSessionsProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const pathname = usePathname();
  const [generation, setGeneration] = useState(0);
  const [index, setIndex] = useState<ChatSessionIndexEntry[] | null>(null);
  const [activeOverride, setActiveOverride] = useState<string | null | undefined>(undefined);

  // Lazy read after hydration (localStorage is client-only).
  const sessions = useMemo<readonly ChatSessionIndexEntry[]>(() => {
    if (!hydrated) return [];
    return index ?? loadChatIndex(browserStorage(), userId);
  }, [hydrated, index, userId]);

  const activeId = useMemo(() => {
    if (!hydrated) return undefined;
    if (activeOverride !== undefined) return activeOverride ?? undefined;
    return loadChatSession(browserStorage(), userId)?.sessionId;
  }, [hydrated, activeOverride, userId]);

  const goToChat = useCallback(() => {
    if (pathname !== "/") router.push("/");
  }, [pathname, router]);

  const select = useCallback(
    (sessionId: string, source = "sidebar") => {
      trackOs("session_switch", { source });
      saveChatSession(browserStorage(), userId, { sessionId });
      setActiveOverride(sessionId);
      setGeneration((g) => g + 1);
      goToChat();
    },
    [userId, goToChat],
  );

  const newChat = useCallback((source = "unknown") => {
    trackOs("new_chat", { source });
    saveChatSession(browserStorage(), userId, undefined);
    setActiveOverride(null);
    setGeneration((g) => g + 1);
    goToChat();
  }, [userId, goToChat]);

  const touch = useCallback(
    (sessionId: string, title?: string) => {
      setIndex(upsertChatIndex(browserStorage(), userId, { sessionId, title }));
      setActiveOverride(sessionId);
    },
    [userId],
  );

  const forget = useCallback(
    (sessionId: string | undefined) => {
      saveChatSession(browserStorage(), userId, undefined);
      if (sessionId) setIndex(removeFromChatIndex(browserStorage(), userId, sessionId));
      setActiveOverride(null);
      setGeneration((g) => g + 1);
    },
    [userId],
  );

  const value = useMemo<ChatSessionsValue>(
    () => ({
      userId,
      hydrated,
      sessions,
      activeId,
      chatKey: `${userId}:${generation}`,
      select,
      newChat,
      touch,
      forget,
    }),
    [userId, hydrated, sessions, activeId, generation, select, newChat, touch, forget],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useChatSessions(): ChatSessionsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChatSessions must be used inside ChatSessionsProvider");
  return v;
}

/** Same as useChatSessions but tolerant of being rendered outside the provider (design fixtures). */
export function useOptionalChatSessions(): ChatSessionsValue | null {
  return useContext(Ctx);
}

/** Cross-component signals (composer focus / prefill) without prop drilling. */
export const COMPOSER_FOCUS_EVENT = "mstrmnd:composer-focus";
export const COMPOSER_PREFILL_EVENT = "mstrmnd:composer-prefill";

export function focusComposer(prefill?: string) {
  if (prefill !== undefined) {
    window.dispatchEvent(new CustomEvent(COMPOSER_PREFILL_EVENT, { detail: prefill }));
  } else {
    window.dispatchEvent(new Event(COMPOSER_FOCUS_EVENT));
  }
}

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(1, Math.round((now - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
