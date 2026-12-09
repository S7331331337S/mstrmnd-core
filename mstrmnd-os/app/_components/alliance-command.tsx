"use client";

import { useEffect, useRef, useState } from "react";
import { activeTurn, runs, usage } from "eve/events";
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
import { trackOs } from "@/app/_components/os/analytics";
import type { GatewayInfo } from "@/app/_components/os/activity-panel";
import { useModelCatalog } from "@/app/_components/os/use-model-catalog";
import { adoptDraft, loadModelPref, modelHeaders, saveModelPref, type ModelPref } from "@/lib/chat-model-prefs";

export interface ModelConfig {
  primary: string;
  fallbacks: string[];
}

/**
 * Persisted Maestro chat. The saved session cursor lives in localStorage
 * (per user), so the conversation is restored from eve's durable session
 * after a remount — switching nav tabs, reloading, or the browser discarding
 * a background tab. We wait for hydration before creating the eve store,
 * because `useEveAgent` reads `initialSession` only once. Switching
 * conversations (sidebar / ⌘K) remounts this component via `chatKey`.
 */
export function AllianceCommand({
  provider,
  firstName,
  model,
  attachments,
}: {
  provider: string;
  firstName: string;
  model: ModelConfig;
  /** False when this deployment has no attachment storage: attaching is hidden. */
  attachments: boolean;
}) {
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
        gateway={{ ...model, runs: 0 }}
        uploader={attachments ? undefined : null}
      />
    );
  }
  return <AllianceChat
      key={chats.chatKey}
      provider={provider}
      firstName={firstName}
      model={model}
      attachments={attachments}
    />;
}

function AllianceChat({
  provider,
  firstName,
  model,
  attachments,
}: {
  provider: string;
  firstName: string;
  model: ModelConfig;
  /** False when this deployment has no attachment storage: attaching is hidden. */
  attachments: boolean;
}) {
  const chats = useChatSessions();
  const { userId, touch, forget, newChat } = chats;
  // Lazy initializer: runs once, on the client (we render only after hydration).
  const [saved] = useState<SavedChatSession | null>(() => loadChatSession(browserStorage(), userId));
  // Sessions this mount already put in the recent list (resuming doesn't bump recency).
  const touched = useRef<string | undefined>(saved?.sessionId);
  // Per-chat model pick (and settings), persisted next to the session cursor.
  const catalog = useModelCatalog();
  const [pref, setPrefState] = useState<ModelPref>(() => loadModelPref(browserStorage(), userId, saved?.sessionId));
  const sessionRef = useRef<string | undefined>(saved?.sessionId);
  const pendingTitle = useRef<string | undefined>(undefined);

  const agent = useEveAgent({
    ...(saved ? { initialSession: saved, resume: true } : {}),
    onSessionChange: (session) => {
      saveChatSession(browserStorage(), userId, session);
      if (session?.sessionId && sessionRef.current !== session.sessionId) {
        sessionRef.current = session.sessionId;
        adoptDraft(browserStorage(), userId, session.sessionId);
      }
      if (session?.sessionId && (touched.current !== session.sessionId || pendingTitle.current)) {
        touched.current = session.sessionId;
        touch(session.sessionId, pendingTitle.current);
        // Server-side session list (cross-browser): best-effort only — never
        // blocks the chat, never throws if the store is down.
        const title = pendingTitle.current;
        void fetch("/api/history", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            sessionId: session.sessionId,
            ...(title ? { title } : {}),
          }),
        }).catch(() => {});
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

  // AI Gateway telemetry straight from eve's session view: the model each
  // run actually used (so a fallback is visible) and recorded token usage.
  const modelRuns = runs(agent.view);
  const lastModel = [...modelRuns].reverse().find((r) => r.modelId)?.modelId;
  const total = usage(agent.view).total;
  // A pick the live catalog doesn't list is ignored (the server falls back the same way).
  const listed = catalog.status !== "ready" || !pref.model || catalog.data.models.some((m) => m.id === pref.model);
  const selected = listed && pref.model ? pref.model : undefined;
  const setPref = (next: ModelPref) => {
    setPrefState(next);
    saveModelPref(browserStorage(), userId, sessionRef.current, next);
    trackOs("model_pick", { model: next.model ?? "default" });
  };
  const gateway: GatewayInfo = {
    ...model,
    primary: selected ?? model.primary,
    selected,
    reasoning: pref.params.reasoning,
    runs: modelRuns.length,
    lastModel,
    usage: total,
  };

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
      gateway={gateway}
      modelControl={{ catalog, pref, defaultModel: model.primary, onChange: setPref }}
      uploader={attachments ? undefined : null}
      sessionId={sessionId}
      onSend={(value, files) => {
        if (agent.status !== "idle") return;
        trackOs("chat_send", {
          turn: agent.messages.filter((m) => m.role === "user").length + 1,
          files: files.length,
        });
        const title = value || files.map((f) => f.filename).join(", ");
        if (agent.messages.length === 0) pendingTitle.current = title;
        else if (sessionId) touch(sessionId);
        void agent.send(
          files.length === 0
            ? value
            : [
                ...(value ? [{ type: "text" as const, text: value }] : []),
                ...files.map((f) => ({ type: "file" as const, data: f.ref, mediaType: f.mediaType, filename: f.filename })),
              ],
          { headers: modelHeaders({ ...pref, model: selected }) },
        );
      }}
      onStop={() => void agent.cancel()}
      onNewChat={() => newChat("chat-header")}
      respond={(answers) => {
        for (const a of answers) {
          const call = agent.messages
            .flatMap((m) => m.parts)
            .find((p) => p.type === "tool" && p.interaction?.interactionId === a.interactionId);
          trackOs("approval_decision", {
            decision: a.optionId ?? "text",
            tool: call && call.type === "tool" ? call.name : "none",
          });
        }
        void agent.respond(answers, { headers: modelHeaders({ ...pref, model: selected }) });
      }}
    />
  );
}
