/* Decision Inbox: pure logic for /lab/decision-inbox.
   Extends the Inline Decisions pattern (/lab/approval-desk, Dec 13 preview):
   a decision card collapses into a one-line, read-only, final receipt, and every
   receipt, announcement and focus decision is built from app state only.
   The visual diff is derived from the raw tool-call trace, so the two views
   cannot drift apart. Zero model calls: the three runs are fixed example data. */

export type Outcome = "approved" | "denied" | "held";
export type Status = "pending" | Outcome;
export type View = "visual" | "trace";

export type Change = { field: string; label: string; before: string; after: string };

/** A raw tool call as the agent issued it. arguments.changes holds the exact edits. */
export type ToolCall = {
  id: string;
  tool: string;
  arguments: { target: string; changes: Change[]; [k: string]: unknown };
};

export type ExampleRun = {
  id: string;
  agent: string;
  run: string;
  action: string;
  scope: string;
  risk: "Low" | "Medium" | "High";
  /** CLI form of the call, shown in the raw trace view. */
  cli: string;
  call: ToolCall;
};

export const EXAMPLE_LABEL = "Example data";

export const EXAMPLE_RUNS: readonly ExampleRun[] = [
  {
    id: "shopify-copy",
    agent: "Catalog agent",
    run: "Shopify product-copy cleanup",
    action: "Rewrite the title and description of one product",
    scope: "1 product · storefront copy",
    risk: "Low",
    cli: "mstrmnd catalog update-product --product example-linen-tote --field title --field description_html",
    call: {
      id: "call_ex_01",
      tool: "shopify.productUpdate",
      arguments: {
        target: "gid://shopify/Product/example-linen-tote",
        changes: [
          { field: "title", label: "Title", before: "tote bag linen natural", after: "Natural Linen Tote Bag" },
          {
            field: "description_html",
            label: "Description",
            before: "nice tote. linen. big size good for shopping",
            after: "A roomy tote in natural linen, sized for market runs and daily carry.",
          },
        ],
      },
    },
  },
  {
    id: "preview-deploy",
    agent: "Release agent",
    run: "Preview deploy check",
    action: "Point the preview branch at a newer Node runtime",
    scope: "Preview environment only · no production alias",
    risk: "Medium",
    cli: "mstrmnd deploy preview --project example-storefront --set nodeVersion=24.x",
    call: {
      id: "call_ex_02",
      tool: "vercel.updateProjectSettings",
      arguments: {
        target: "example-storefront (preview)",
        changes: [{ field: "nodeVersion", label: "Node.js version", before: "22.x", after: "24.x" }],
      },
    },
  },
  {
    id: "board-writeback",
    agent: "Board agent",
    run: "Board writeback",
    action: "Move one Board card to Done and add a closing note",
    scope: "1 Board card · writeback",
    risk: "Medium",
    cli: "mstrmnd board writeback --card example-card-114 --status done",
    call: {
      id: "call_ex_03",
      tool: "board.writeback",
      arguments: {
        target: "board/example-card-114",
        changes: [
          { field: "status", label: "Status", before: "In review", after: "Done" },
          { field: "note", label: "Note", before: "(none)", after: "Copy approved by owner; closing." },
        ],
      },
    },
  },
];

/** The visual before/after diff for a run: read straight out of the raw tool-call arguments. */
export function diffOf(run: ExampleRun): Change[] {
  return run.call.arguments.changes.map((c) => ({ ...c }));
}

/** The raw trace, read-only: the CLI line plus the JSON tool call, exactly as recorded. */
export function rawTrace(run: ExampleRun): string {
  return "$ " + run.cli + "\n" + JSON.stringify({ type: "tool-call", ...run.call }, null, 2);
}

/** Pull the changes back out of the rendered raw trace text, so a test can compare what is shown. */
export function changesFromTraceText(text: string): Change[] {
  const json = text.slice(text.indexOf("\n") + 1);
  const parsed = JSON.parse(json) as { arguments: { changes: Change[] } };
  return parsed.arguments.changes;
}

/* ---------------------------------------------------------------- state */

export type Item = { runId: string; status: Status; seq: number | null };
export type InboxState = {
  items: Item[];
  selected: number;
  view: View;
  /** Resolution order, append-only: receipts are numbered in the order they were decided. */
  resolvedCount: number;
  announce: string;
};

export function initialState(): InboxState {
  return {
    items: EXAMPLE_RUNS.map((r) => ({ runId: r.id, status: "pending" as Status, seq: null })),
    selected: 0,
    view: "visual",
    resolvedCount: 0,
    announce: "",
  };
}

export const isActionable = (it: Pick<Item, "status">): boolean => it.status === "pending";

export const runOf = (it: Pick<Item, "runId">): ExampleRun => EXAMPLE_RUNS.find((r) => r.id === it.runId)!;

export const OUTCOME_HEAD: Record<Outcome, string> = {
  approved: "Approved",
  denied: "Denied",
  held: "Held",
};

export function diffLine(diff: Change[]): string {
  return diff.map((d) => d.label + " " + d.before + " → " + d.after).join(", ");
}

export type ReceiptParts = { head: string; note: string | null; values: string; struck: boolean };

/** Receipt text, built from app state (the run's diff and the recorded outcome) only. */
export function receiptParts(run: ExampleRun, status: Status): ReceiptParts {
  if (status === "pending") return { head: "", note: null, values: "", struck: false };
  return {
    head: OUTCOME_HEAD[status],
    note: status === "approved" ? "applied to example data" : "not applied",
    values: diffLine(diffOf(run)),
    struck: status !== "approved",
  };
}

export function receiptText(run: ExampleRun, status: Status): string {
  const p = receiptParts(run, status);
  return [p.head, p.note, p.values].filter(Boolean).join(" · ");
}

/**
 * Resolve an item exactly once. An item that is already resolved is returned untouched,
 * and the same state object is returned, so receipts are final and append-only.
 */
export function resolveItem(state: InboxState, index: number, outcome: Outcome): InboxState {
  const it = state.items[index];
  if (!it || it.status !== "pending") return state;
  const items = state.items.slice();
  const seq = state.resolvedCount + 1;
  items[index] = { ...it, status: outcome, seq };
  const run = runOf(it);
  return {
    ...state,
    items,
    resolvedCount: seq,
    announce: run.run + ": " + receiptText(run, outcome),
  };
}

export function selectItem(state: InboxState, index: number): InboxState {
  const n = state.items.length;
  const i = Math.max(0, Math.min(n - 1, index));
  return i === state.selected ? state : { ...state, selected: i };
}

export function moveSelection(state: InboxState, delta: 1 | -1): InboxState {
  return selectItem(state, state.selected + delta);
}

/**
 * A resolved item keeps its final receipt in both views. When Raw trace is active, the read-only
 * trace of the recorded call is shown underneath the receipt so a decision can be audited.
 */
export function showResolvedTrace(status: Status, view: View): boolean {
  return status !== "pending" && view === "trace";
}

export function toggleView(state: InboxState): InboxState {
  return { ...state, view: state.view === "visual" ? "trace" : "visual" };
}

/** Demo reset: the example queue runs again from the top. */
export function rerunQueue(): InboxState {
  return { ...initialState(), announce: "Example queue re-run. 3 example decisions pending." };
}

/* ------------------------------------------------------------- keyboard */

export type FocusSpot = {
  tag: string;
  isApprove: boolean;
  isDeny: boolean;
  isHold: boolean;
  inDetail: boolean;
  editable: boolean;
};

export type KeyAction =
  | { type: "none" }
  | { type: "approve" }
  | { type: "deny" }
  | { type: "next" }
  | { type: "prev" }
  | { type: "toggle" }
  | { type: "native" };

/**
 * Approval Desk key rules, carried over:
 * - Esc denies the active pending item.
 * - Enter approves ONLY when focus is explicitly on the Approve button. On Deny, Hold or any
 *   other button, Enter activates that button natively; anywhere else (heading, list, body) it does nothing.
 */
export function keyAction(key: string, spot: FocusSpot | null, mods = false): KeyAction {
  if (mods) return { type: "none" };
  if (spot?.editable) return { type: "none" };
  if (key === "Escape") return { type: "deny" };
  if (key === "Enter") {
    if (spot?.isApprove) return { type: "approve" };
    if (spot && (spot.isDeny || spot.isHold || spot.tag === "button" || spot.tag === "a")) return { type: "native" };
    return { type: "none" };
  }
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (k === "j" || key === "ArrowDown") return { type: "next" };
  if (k === "k" || key === "ArrowUp") return { type: "prev" };
  if (k === "t") return { type: "toggle" };
  return { type: "none" };
}

/** Focus on load or on selecting an item lands on the item heading, never on Approve. */
export function selectionFocusTarget(status: Status): "heading" | "receipt" {
  return status === "pending" ? "heading" : "receipt";
}

/* ------------------------------------------------------------- contrast */

export type RGB = [number, number, number];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** OKLCH -> gamma-encoded sRGB (clipped). */
export function oklchToRgb(L: number, C: number, hDeg: number): RGB {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const clip = (x: number) => Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, x)))));
  return [clip(r), clip(g), clip(bb)];
}

export function luminance([r, g, b]: RGB): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
