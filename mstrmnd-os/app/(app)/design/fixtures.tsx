"use client";

import { useState } from "react";
import type { EveMessage } from "eve/react";
import { ChatView } from "@/app/_components/os/chat-view";
import type { CatalogPayload } from "@/app/_components/os/use-model-catalog";
import type { ModelPref } from "@/lib/chat-model-prefs";
import type { Uploader } from "@/app/_components/os/attachments";
import { genUiMessages } from "./genui-fixtures";

/** /design never uploads: files are "stored" in the browser only. */
const fakeUpload: Uploader = (file) =>
  new Promise((resolve) =>
    setTimeout(
      () => resolve({ ref: `fixture:${file.name}`, mediaType: file.type || "text/plain", filename: file.name, size: file.size }),
      600,
    ),
  );

const t = (s: string) => s;

/** Hand-written eve message shapes covering every renderer. */
function fixtureMessages(approved: string | null): EveMessage[] {
  const approval = {
    interactionId: "ix_exec_1",
    turnId: "turn_2",
    stepIndex: 3,
    request: {
      kind: "approval",
      title: "Run code in the sandbox?",
      prompt:
        "Maestro wants to run a short Python script in an isolated sandbox (no network) to compute the scoring table for the three trends.",
      options: [
        { id: "approve", label: "Approve and run", style: "primary" },
        { id: "deny", label: "Deny", style: "danger" },
      ],
    },
    call: { callId: "call_exec", name: "execute_code" },
    status: approved ? "settled" : "open",
    ...(approved ? { outcome: approved === "approve" ? "accepted" : "declined", answer: { interactionId: "ix_exec_1", optionId: approved } } : {}),
  };

  return [
    {
      id: "m1",
      role: "user",
      metadata: { status: "complete", turnId: "turn_1" },
      parts: [{ type: "text", text: t("Research the top 3 agent-commerce trends this month, then have the Critic stress-test them.") }],
    },
    {
      id: "m2",
      role: "assistant",
      metadata: { status: "complete", turnId: "turn_1" },
      parts: [
        { type: "reasoning", state: "done", text: "Pull prior notes from the Third-Mind, delegate research, then route findings to the Critic." },
        { type: "tool", callId: "call_mem", stepIndex: 0, kind: "tool", name: "memory_search", label: "Search Third-Mind", state: "completed", input: { query: "agent commerce" }, output: { hits: 3 } },
        { type: "tool", callId: "call_research", stepIndex: 1, kind: "agent", name: "agent", label: "Researcher", state: "completed", input: { agent: "researcher", goal: "Top agent-commerce trends, Nov 2026" }, output: { confidence: "medium-high" } },
        { type: "tool", callId: "call_council", stepIndex: 2, kind: "tool", name: "workflow", label: "Parallel council", state: "completed", input: { question: "Which trend matters most for indie shops?" } },
        { type: "tool", callId: "c1", parentCallId: "call_council", stepIndex: 2, kind: "tool", name: "consider", label: "Researcher perspective", state: "completed" },
        { type: "tool", callId: "c2", parentCallId: "call_council", stepIndex: 2, kind: "tool", name: "consider", label: "Critic perspective", state: "completed" },
        { type: "tool", callId: "c3", parentCallId: "call_council", stepIndex: 2, kind: "tool", name: "consider", label: "Strategist perspective", state: "completed" },
        {
          type: "text",
          state: "done",
          text: t(
            "Here's what the alliance found.\n\n1. **Agent-ready catalogs**: AI shopping agents now read structured product data first, so shops with clean variants and GTINs get recommended.\n2. **Checkout inside chat**: buyers complete purchases without leaving the assistant.\n3. **Invoice-to-shelf automation**: wholesale invoices become live inventory in minutes.\n\nThe Critic flagged #2 as the riskiest: payment-trust and returns policy are still unclear. I'd like to score all three with a quick script before recommending one.",
          ),
        },
      ],
    },
    {
      id: "m3",
      role: "user",
      metadata: { status: "complete", turnId: "turn_2" },
      parts: [{ type: "text", text: t("Yes, score them and save the winner to memory.") }],
    },
    {
      id: "m4",
      role: "assistant",
      metadata: { status: approved ? "complete" : "streaming", turnId: "turn_2" },
      parts: [
        { type: "tool", callId: "call_read", stepIndex: 0, kind: "tool", name: "memory_read", label: "Read observation", state: "completed", input: { key: "offers" } },
        {
          type: "tool",
          callId: "call_exec",
          stepIndex: 3,
          kind: "tool",
          name: "execute_code",
          label: "Execute code",
          state: approved ? (approved === "approve" ? "running" : "rejected") : "approval",
          input: { language: "python", code: "trends = {'catalogs': 8.6, 'chat-checkout': 6.1, 'invoice-to-shelf': 7.9}\nprint(max(trends, key=trends.get))" },
          interaction: approval,
        },
        ...(approved === "approve"
          ? [{ type: "text", state: "streaming", text: t("Running the scoring script now") }]
          : []),
      ],
    },
  ] as unknown as EveMessage[];
}

export function DesignFixtures({ provider, set, catalog }: { provider: string; set?: string; catalog: CatalogPayload }) {
  const [pref, setPref] = useState<ModelPref>({ params: {} });
  const [approved, setApproved] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const genui = set === "genui";
  const base = genui ? genUiMessages() : fixtureMessages(approved);
  const messages = reply
    ? ([...base, { id: "reply", role: "user", metadata: { status: "complete" }, parts: [{ type: "text", text: reply }] }] as unknown as EveMessage[])
    : base;
  return (
    <div id="approval-host" className="h-full">
      <ChatView
        title={genui ? "Where do we stand for Friday?" : "Research the top 3 agent-commerce trends this month"}
        messages={messages}
        status={!genui && approved === "approve" ? "busy" : "idle"}
        turnOpen
        subagentEvents={1}
        provider={provider}
        firstName="Steele"
        onSend={(text) => genui && text && setReply(text)}
        uploader={fakeUpload}
        onStop={() => setApproved(null)}
        onNewChat={() => setApproved(null)}
        respond={(answers) => setApproved(answers[0]?.optionId ?? null)}
        modelControl={{ catalog: { status: "ready", data: catalog }, pref, defaultModel: catalog.default, onChange: setPref }}
        gateway={{
          primary: pref.model ?? catalog.default,
          selected: pref.model,
          reasoning: pref.params.reasoning,
          fallbacks: ["openai/gpt-oss-120b"],
          runs: 5,
          lastModel: genui ? "google/gemini-2.5-flash" : "openai/gpt-oss-120b",
          usage: { inputTokens: 18420, outputTokens: 2310, cacheReadTokens: 6100, costUsd: 0.0042 },
        }}
        banner={
          <div className="border-b border-line bg-surface-2/60 px-4 py-2 text-center">
            <span className="label">Design fixtures · static data · nothing here calls the agent</span>
          </div>
        }
      />
    </div>
  );
}
