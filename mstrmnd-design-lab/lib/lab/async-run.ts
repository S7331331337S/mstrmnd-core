export type CallerId = "owner" | "analyst" | "contractor";

export type ToolName =
  | "catalog_audit"
  | "price_history_pull"
  | "summarize_brief"
  | "draft_reply"
  | "publish_changes";

export type ToolMode = "background" | "foreground";

export type ToolCallStatus =
  | "queued"
  | "running"
  | "completed"
  | "refused"
  | "pending-approval";

export type ApprovalStatus = "pending" | "resolved";

export interface CallerProfile {
  id: CallerId;
  label: string;
  roleSummary: string;
  allowlist: readonly ToolName[];
}

export interface ToolDefinition {
  name: ToolName;
  label: string;
  mode: ToolMode;
  requiresApproval: boolean;
  description: string;
}

export interface TranscriptEntry {
  id: string;
  slotIndex: number;
  callId: string;
  turnId: string;
  tool: ToolName;
  mode: ToolMode;
  status: ToolCallStatus;
  startedAtStep: number;
  completedAtStep?: number;
  landedAtStep?: number;
  lateResultApplied: boolean;
  summary: string;
  result?: string;
  refusalReason?: string;
  approvalId?: string;
}

export interface PendingApprovalBlock {
  id: string;
  kind: "pending-approval";
  turnId: string;
  callId: string;
  tool: ToolName;
  status: ApprovalStatus;
  summary: string;
  requestedAtStep: number;
  resolvedAtStep?: number;
  resolutionNote?: string;
  decisionInboxRef: string;
}

export interface NoteBlock {
  id: string;
  kind: "note";
  turnId: string;
  step: number;
  text: string;
}

export type TranscriptBlock = PendingApprovalBlock | NoteBlock;

export type RunEvent =
  | {
      id: string;
      step: number;
      turnId: string;
      kind: "tool_start";
      callId: string;
      tool: ToolName;
      mode: ToolMode;
      summary: string;
      foregroundResult?: string;
      requiresApproval?: boolean;
      approvalId?: string;
      approvalSummary?: string;
      decisionInboxRef?: string;
    }
  | {
      id: string;
      step: number;
      turnId: string;
      kind: "late_result";
      callId: string;
      tool: ToolName;
      result: string;
    }
  | {
      id: string;
      step: number;
      turnId: string;
      kind: "approval_resolved";
      approvalId: string;
      callId: string;
      resolutionNote: string;
      result: string;
    };

export interface TranscriptState {
  caller: CallerId;
  toolCallConcurrency: number;
  currentStep: number;
  totalSteps: number;
  entries: TranscriptEntry[];
  blocks: TranscriptBlock[];
  appliedEventIds: string[];
  appliedLateResultCallIds: string[];
  activeRunningCount: number;
  activeBackgroundCount: number;
  activeForegroundCount: number;
  queuedCount: number;
  lastEventCaption: string;
}

export const DEFAULT_TOOL_CALL_CONCURRENCY = 2;

export const KNOWN_TOOLS: readonly ToolDefinition[] = [
  {
    name: "catalog_audit",
    label: "catalog_audit",
    mode: "background",
    requiresApproval: false,
    description: "Scan Q4 SKU catalog for drift, missing attributes, and stock mismatches.",
  },
  {
    name: "price_history_pull",
    label: "price_history_pull",
    mode: "background",
    requiresApproval: false,
    description: "Fetch 90-day margin and price-history series across merchant channels.",
  },
  {
    name: "summarize_brief",
    label: "summarize_brief",
    mode: "foreground",
    requiresApproval: false,
    description: "Condense merchant intake brief into structured operator takeaways.",
  },
  {
    name: "draft_reply",
    label: "draft_reply",
    mode: "foreground",
    requiresApproval: false,
    description: "Prepare partner status update draft for operator review.",
  },
  {
    name: "publish_changes",
    label: "publish_changes",
    mode: "foreground",
    requiresApproval: true,
    description: "Stage and publish validated catalog price adjustments (requires human approval).",
  },
] as const;

export const KNOWN_TOOL_NAMES: readonly ToolName[] = KNOWN_TOOLS.map((t) => t.name);

export const CALLER_PROFILES: readonly CallerProfile[] = [
  {
    id: "owner",
    label: "Owner",
    roleSummary: "Full workspace allowlist (5/5 tools)",
    allowlist: [
      "catalog_audit",
      "price_history_pull",
      "summarize_brief",
      "draft_reply",
      "publish_changes",
    ],
  },
  {
    id: "analyst",
    label: "Analyst",
    roleSummary: "Read-only audit & synthesis (4/5 tools)",
    allowlist: [
      "catalog_audit",
      "price_history_pull",
      "summarize_brief",
      "draft_reply",
    ],
  },
  {
    id: "contractor",
    label: "Contractor",
    roleSummary: "Narrow brief-only allowlist (2/5 tools)",
    allowlist: ["catalog_audit", "summarize_brief"],
  },
] as const;

const CALLER_ALLOWLIST_MAP: Record<CallerId, readonly ToolName[]> = {
  owner: CALLER_PROFILES[0].allowlist,
  analyst: CALLER_PROFILES[1].allowlist,
  contractor: CALLER_PROFILES[2].allowlist,
};

export const FIXTURE_PROMPT =
  "Audit the Q4 SKU catalog, pull 90-day price history, summarize the merchant brief, draft the partner reply, and prepare catalog changes for publish.";

export const FIXTURE_EVENTS: readonly RunEvent[] = [
  {
    id: "evt-1-catalog-audit-start",
    step: 1,
    turnId: "turn-1",
    kind: "tool_start",
    callId: "call-01",
    tool: "catalog_audit",
    mode: "background",
    summary: "Started async SKU audit across 142 active Q4 catalog items.",
  },
  {
    id: "evt-2-price-history-start",
    step: 2,
    turnId: "turn-1",
    kind: "tool_start",
    callId: "call-02",
    tool: "price_history_pull",
    mode: "background",
    summary: "Started async 90-day price history pull across 3 storefront channels.",
  },
  {
    id: "evt-3-summarize-brief",
    step: 3,
    turnId: "turn-1",
    kind: "tool_start",
    callId: "call-03",
    tool: "summarize_brief",
    mode: "foreground",
    summary: "Distill merchant Q4 launch brief while background jobs continue.",
    foregroundResult: "3 priority collections flagged; margin floor locked at 42%.",
  },
  {
    id: "evt-4-draft-reply",
    step: 4,
    turnId: "turn-1",
    kind: "tool_start",
    callId: "call-04",
    tool: "draft_reply",
    mode: "foreground",
    summary: "Compose partner status note referencing pending audit checks.",
    foregroundResult: "Draft saved to operator clipboard (184 words, zero external send).",
  },
  {
    id: "evt-5-catalog-audit-late",
    step: 5,
    turnId: "turn-1",
    kind: "late_result",
    callId: "call-01",
    tool: "catalog_audit",
    result: "142 SKUs verified · 3 price-drift anomalies isolated (SKU-408, SKU-419, SKU-512).",
  },
  {
    id: "evt-6-publish-changes",
    step: 6,
    turnId: "turn-2",
    kind: "tool_start",
    callId: "call-05",
    tool: "publish_changes",
    mode: "foreground",
    summary: "Request human sign-off to publish 3 corrected SKU price rows.",
    requiresApproval: true,
    approvalId: "appr-4082",
    approvalSummary: "Publish 3 SKU price adjustments to storefront staging (delta +$1.40 avg).",
    decisionInboxRef: "Decision Inbox · #DI-4082",
  },
  {
    id: "evt-7-price-history-late",
    step: 7,
    turnId: "turn-2",
    kind: "late_result",
    callId: "call-02",
    tool: "price_history_pull",
    result: "90-day series indexed (2,610 rows) · 0 floor breaches detected.",
  },
  {
    id: "evt-8-approval-resolved",
    step: 8,
    turnId: "turn-2",
    kind: "approval_resolved",
    approvalId: "appr-4082",
    callId: "call-05",
    resolutionNote: "Fixture receipt: approved in Decision Inbox (#DI-4082).",
    result: "3 SKU adjustments staged for release; receipt logged.",
  },
] as const;

export const STEP_CAPTIONS: readonly string[] = [
  "Step 0 · Operator prompt received. Ready to start governed run.",
  "Step 1 · Async catalog_audit dispatched in background.",
  "Step 2 · Async price_history_pull dispatched in background.",
  "Step 3 · Foreground summarize_brief requested under concurrency guard.",
  "Step 4 · Foreground draft_reply requested while background tools remain active.",
  "Step 5 · Late result for catalog_audit landed in place on #01; queued foreground calls drain.",
  "Step 6 · publish_changes requested (human approval gate or caller refusal).",
  "Step 7 · Late result for price_history_pull landed in place on #02.",
  "Step 8 · Fixture approval receipt resolved; pending approvals list clears.",
];

export function isKnownCaller(caller: string): caller is CallerId {
  return Object.prototype.hasOwnProperty.call(CALLER_ALLOWLIST_MAP, caller);
}

export function isKnownTool(tool: string): tool is ToolName {
  return (KNOWN_TOOL_NAMES as readonly string[]).includes(tool);
}

/**
 * Intersects a caller's static allowlist with the available tool list.
 * Unknown callers or unknown tools fail closed (empty intersection / refused).
 */
export function getEffectiveAllowlist(
  caller: string,
  availableTools: readonly string[] = KNOWN_TOOL_NAMES,
): ToolName[] {
  if (!isKnownCaller(caller)) {
    return [];
  }
  const availableSet = new Set(availableTools);
  return CALLER_ALLOWLIST_MAP[caller].filter(
    (tool) => isKnownTool(tool) && availableSet.has(tool),
  );
}

export function checkCallerAllowlist(
  caller: string,
  tool: string,
  availableTools: readonly string[] = KNOWN_TOOL_NAMES,
): { allowed: boolean; reason: string } {
  if (!isKnownCaller(caller)) {
    return {
      allowed: false,
      reason: "Refused by caller allowlist (unknown caller)",
    };
  }
  if (!isKnownTool(tool) || !availableTools.includes(tool)) {
    return {
      allowed: false,
      reason: "Refused by caller allowlist (unknown tool)",
    };
  }
  const effective = getEffectiveAllowlist(caller, availableTools);
  if (!effective.includes(tool)) {
    return {
      allowed: false,
      reason: "Refused by caller allowlist",
    };
  }
  return {
    allowed: true,
    reason: "Allowed by caller allowlist",
  };
}

/**
 * Mirrors vercel/eve selectPendingApprovals(state, turnId?) semantics:
 * returns only blocks with kind === "pending-approval" and status === "pending",
 * optionally scoped to a single turnId.
 */
export function selectPendingApprovals(
  state: Pick<TranscriptState, "blocks">,
  turnId?: string,
): PendingApprovalBlock[] {
  return state.blocks.filter(
    (block): block is PendingApprovalBlock =>
      block.kind === "pending-approval" &&
      block.status === "pending" &&
      (turnId === undefined || block.turnId === turnId),
  );
}

function recountConcurrency(
  entries: readonly TranscriptEntry[],
): Pick<
  TranscriptState,
  "activeRunningCount" | "activeBackgroundCount" | "activeForegroundCount" | "queuedCount"
> {
  let activeBackgroundCount = 0;
  let activeForegroundCount = 0;
  let queuedCount = 0;
  for (const entry of entries) {
    if (entry.status === "running") {
      if (entry.mode === "background") activeBackgroundCount += 1;
      else activeForegroundCount += 1;
    } else if (entry.status === "queued") {
      queuedCount += 1;
    }
  }
  return {
    activeRunningCount: activeBackgroundCount + activeForegroundCount,
    activeBackgroundCount,
    activeForegroundCount,
    queuedCount,
  };
}

function drainQueuedEntries(
  entries: TranscriptEntry[],
  concurrency: number,
  step: number,
  foregroundResults: Map<string, string>,
): TranscriptEntry[] {
  const next = entries.map((e) => ({ ...e }));
  let running = next.filter((e) => e.status === "running").length;

  for (const entry of next) {
    if (entry.status !== "queued") continue;
    if (running >= concurrency) break;

    if (entry.mode === "background") {
      entry.status = "running";
      running += 1;
    } else {
      // Foreground call executes and completes once a concurrency slot is available.
      entry.status = "completed";
      entry.completedAtStep = step;
      entry.result = foregroundResults.get(entry.callId) ?? entry.result ?? "Completed.";
    }
  }

  return next;
}

export function createInitialRunState(
  caller: CallerId = "owner",
  toolCallConcurrency: number = DEFAULT_TOOL_CALL_CONCURRENCY,
): TranscriptState {
  const clampedConcurrency = Math.max(1, Math.min(4, Math.floor(toolCallConcurrency)));
  return {
    caller,
    toolCallConcurrency: clampedConcurrency,
    currentStep: 0,
    totalSteps: FIXTURE_EVENTS.length,
    entries: [],
    blocks: [],
    appliedEventIds: [],
    appliedLateResultCallIds: [],
    activeRunningCount: 0,
    activeBackgroundCount: 0,
    activeForegroundCount: 0,
    queuedCount: 0,
    lastEventCaption: STEP_CAPTIONS[0],
  };
}

const FOREGROUND_RESULT_BY_CALL_ID = new Map<string, string>(
  FIXTURE_EVENTS.filter(
    (e): e is Extract<RunEvent, { kind: "tool_start" }> =>
      e.kind === "tool_start" && typeof e.foregroundResult === "string",
  ).map((e) => [e.callId, e.foregroundResult!]),
);

/**
 * Pure, idempotent reducer for applying a single run event.
 * - Late results update the original entry IN PLACE without changing order or length.
 * - Applying the same event or late result twice is a strict no-op.
 * - Allowlist checks fail closed before any tool starts.
 * - Concurrency limits queue excess calls and drain them as slots free up.
 */
export function applyRunEvent(
  state: TranscriptState,
  event: RunEvent,
  availableTools: readonly string[] = KNOWN_TOOL_NAMES,
): TranscriptState {
  if (state.appliedEventIds.includes(event.id)) {
    return state;
  }

  let entries = state.entries.map((e) => ({ ...e }));
  let blocks = state.blocks.map((b) => ({ ...b }));
  const appliedEventIds = [...state.appliedEventIds, event.id];
  const appliedLateResultCallIds = [...state.appliedLateResultCallIds];

  if (event.kind === "tool_start") {
    const policy = checkCallerAllowlist(state.caller, event.tool, availableTools);
    const slotIndex = entries.length + 1;

    if (!policy.allowed) {
      entries.push({
        id: `entry-${event.callId}`,
        slotIndex,
        callId: event.callId,
        turnId: event.turnId,
        tool: event.tool,
        mode: event.mode,
        status: "refused",
        startedAtStep: event.step,
        lateResultApplied: false,
        summary: event.summary,
        refusalReason: policy.reason,
      });
    } else if (event.requiresApproval) {
      const approvalId = event.approvalId ?? `appr-${event.callId}`;
      entries.push({
        id: `entry-${event.callId}`,
        slotIndex,
        callId: event.callId,
        turnId: event.turnId,
        tool: event.tool,
        mode: event.mode,
        status: "pending-approval",
        startedAtStep: event.step,
        lateResultApplied: false,
        summary: event.summary,
        approvalId,
      });
      blocks.push({
        id: approvalId,
        kind: "pending-approval",
        turnId: event.turnId,
        callId: event.callId,
        tool: event.tool,
        status: "pending",
        summary: event.approvalSummary ?? event.summary,
        requestedAtStep: event.step,
        decisionInboxRef: event.decisionInboxRef ?? "Decision Inbox",
      });
    } else {
      const runningCount = entries.filter((e) => e.status === "running").length;
      if (runningCount >= state.toolCallConcurrency) {
        entries.push({
          id: `entry-${event.callId}`,
          slotIndex,
          callId: event.callId,
          turnId: event.turnId,
          tool: event.tool,
          mode: event.mode,
          status: "queued",
          startedAtStep: event.step,
          lateResultApplied: false,
          summary: event.summary,
        });
      } else if (event.mode === "background") {
        entries.push({
          id: `entry-${event.callId}`,
          slotIndex,
          callId: event.callId,
          turnId: event.turnId,
          tool: event.tool,
          mode: event.mode,
          status: "running",
          startedAtStep: event.step,
          lateResultApplied: false,
          summary: event.summary,
        });
      } else {
        entries.push({
          id: `entry-${event.callId}`,
          slotIndex,
          callId: event.callId,
          turnId: event.turnId,
          tool: event.tool,
          mode: event.mode,
          status: "completed",
          startedAtStep: event.step,
          completedAtStep: event.step,
          lateResultApplied: false,
          summary: event.summary,
          result: event.foregroundResult ?? "Completed.",
        });
      }
    }
  } else if (event.kind === "late_result") {
    // Idempotency guard: a late result can never be applied twice to the same callId.
    if (appliedLateResultCallIds.includes(event.callId)) {
      return state;
    }

    const idx = entries.findIndex((e) => e.callId === event.callId);
    if (idx !== -1) {
      const target = entries[idx];
      // Only update in place if the original call actually started (not refused).
      if (target.status !== "refused" && !target.lateResultApplied) {
        entries[idx] = {
          ...target,
          status: "completed",
          completedAtStep: event.step,
          landedAtStep: event.step,
          lateResultApplied: true,
          result: event.result,
        };
        appliedLateResultCallIds.push(event.callId);
        // Freeing a background slot allows queued calls to drain.
        entries = drainQueuedEntries(
          entries,
          state.toolCallConcurrency,
          event.step,
          FOREGROUND_RESULT_BY_CALL_ID,
        );
      }
    }
  } else if (event.kind === "approval_resolved") {
    const blockIdx = blocks.findIndex(
      (b) => b.kind === "pending-approval" && b.id === event.approvalId,
    );
    if (blockIdx !== -1) {
      const existing = blocks[blockIdx];
      if (existing.kind === "pending-approval" && existing.status === "pending") {
        blocks[blockIdx] = {
          ...existing,
          status: "resolved",
          resolvedAtStep: event.step,
          resolutionNote: event.resolutionNote,
        };
      }
    }
    const entryIdx = entries.findIndex((e) => e.callId === event.callId);
    if (entryIdx !== -1 && entries[entryIdx].status === "pending-approval") {
      entries[entryIdx] = {
        ...entries[entryIdx],
        status: "completed",
        completedAtStep: event.step,
        result: event.result,
      };
    }
  }

  const counts = recountConcurrency(entries);
  return {
    ...state,
    currentStep: Math.max(state.currentStep, event.step),
    entries,
    blocks,
    appliedEventIds,
    appliedLateResultCallIds,
    ...counts,
    lastEventCaption: STEP_CAPTIONS[event.step] ?? state.lastEventCaption,
  };
}

export function buildRunStateAtStep(
  step: number,
  caller: CallerId = "owner",
  toolCallConcurrency: number = DEFAULT_TOOL_CALL_CONCURRENCY,
): TranscriptState {
  const clampedStep = Math.max(0, Math.min(FIXTURE_EVENTS.length, Math.floor(step)));
  let state = createInitialRunState(caller, toolCallConcurrency);
  for (let i = 0; i < clampedStep; i += 1) {
    state = applyRunEvent(state, FIXTURE_EVENTS[i]);
  }
  return {
    ...state,
    currentStep: clampedStep,
    lastEventCaption: STEP_CAPTIONS[clampedStep] ?? state.lastEventCaption,
  };
}
