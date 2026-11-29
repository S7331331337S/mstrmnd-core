"use client";

import { useEffect, useRef, useState } from "react";
import { activeTurn } from "eve/events";
import { useEveAgent } from "eve/react";
import {
  isUnresumableSessionError,
  loadChatSession,
  saveChatSession,
  type SavedChatSession,
} from "@/lib/chat-session-store";
import { browserStorage, useChatSessions } from "@/app/_components/os/chat-sessions";
import { ChatView } from "@/app/_components/os/chat-view";
import { textOf } from "@/app/_components/os/transcript";

/**
 * Persisted Maestro chat. The saved session cursor lives in localStorage
 * (per user), so the conversation is restored from eve's durable session
 * after a remount — switching nav tabs, reloading, or the browser discarding
 * a background tab. We wait for hydration before creating the eve store,
 * because `useEveAgent` reads `initialSession` only once. Switching
 * conversations (sidebar / ⌘K) remounts this component via `chatKey`.
 */
export function AllianceCommand({ provider, firstName }: { provider: string; firstName: string }) {
  const chats = useChatSessions();
  if (!chats.hydrated) {
    return (
      <ChatView
        title=""
        messages={[]}
        status="resuming"
        turnOpen={false}
        subagentEvents={0}
        provider={provider}
        firstName={firstName}
        onSend={() => {}}
        onStop={() => {}}
        onNewChat={() => {}}
        respond={() => {}}
      />
    );
  }
  return <AllianceChat key={chats.chatKey} provider={provider} firstName={firstName} />;
}

function AllianceChat({ provider, firstName }: { provider: string; firstName: string }) {
  const chats = useChatSessions();
  const { userId, touch, forget, newChat } = chats;
  // Lazy initializer: runs once, on the client (we render only after hydration).
  const [saved] = useState<SavedChatSession | null>(() => loadChatSession(browserStorage(), userId));
  // Sessions this mount already put in the recent list (resuming doesn't bump recency).
  const touched = useRef<string | undefined>(saved?.sessionId);
  const pendingTitle = useRef<string | undefined>(undefined);

  const agent = useEveAgent({
    ...(saved ? { initialSession: saved, resume: true } : {}),
    onSessionChange: (session) => {
      saveChatSession(browserStorage(), userId, session);
      if (session?.sessionId && (touched.current !== session.sessionId || pendingTitle.current)) {
        touched.current = session.sessionId;
        touch(session.sessionId, pendingTitle.current);
        pendingTitle.current = undefined;
      }
    },
    onFinish: () => {
      if (touched.current) touch(touched.current);
    },
    onError: (error) => {
      // An expired/stranded/foreign session can't be replayed: drop the
      // pointer and start clean rather than leaving a dead chat on screen.
      if (saved && agent.messages.length === 0 && isUnresumableSessionError(error)) {
        forget(saved.sessionId);
      }
    },
  });

  // eve 1.0: status is "idle" | "busy" | "resuming"; whether a turn can be
  // cancelled comes from the session view, not the status.
  const turnOpen = activeTurn(agent.view) !== undefined;
  // v27 session events: a subagent call opens a child session.
  const subagentEvents = agent.events.filter((e) => e.type === "child.opened").length;

  const sessionId = agent.session?.sessionId;
  const firstUser = agent.messages.find((m) => m.role === "user");
  const firstUserText = firstUser ? textOf(firstUser) : "";
  const entry = chats.sessions.find((s) => s.sessionId === sessionId);

  // Chats saved before the recent list existed (#95 pointer only) join it on resume.
  const known = entry !== undefined;
  useEffect(() => {
    if (sessionId && !known && firstUserText) touch(sessionId, firstUserText);
  }, [sessionId, known, firstUserText, touch]);

  return (
    <ChatView
      title={entry?.title || firstUserText}
      messages={agent.messages}
      status={agent.status}
      error={agent.error}
      turnOpen={turnOpen}
      subagentEvents={subagentEvents}
      provider={provider}
      firstName={firstName}
      onSend={(value) => {
        if (agent.status !== "idle") return;
        if (agent.messages.length === 0) pendingTitle.current = value;
        else if (sessionId) touch(sessionId);
        void agent.send(value);
      }}
      onStop={() => void agent.cancel()}
      onNewChat={newChat}
      respond={(answers) => void agent.respond(answers)}
    />
  );
}
