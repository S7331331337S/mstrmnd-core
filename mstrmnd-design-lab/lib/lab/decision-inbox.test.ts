import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EXAMPLE_RUNS,
  changesFromTraceText,
  contrastRatio,
  diffOf,
  initialState,
  isActionable,
  keyAction,
  moveSelection,
  oklchToRgb,
  rawTrace,
  receiptParts,
  receiptText,
  rerunQueue,
  resolveItem,
  runOf,
  selectItem,
  showResolvedTrace,
  toggleView,
  type FocusSpot,
} from "./decision-inbox.ts";

const spot = (p: Partial<FocusSpot>): FocusSpot => ({ tag: "div", isApprove: false, isDeny: false, isHold: false, inDetail: false, editable: false, ...p });

test("there are exactly 3 deterministic example runs", () => {
  assert.equal(EXAMPLE_RUNS.length, 3);
  assert.deepEqual(EXAMPLE_RUNS.map((r) => r.run), ["Shopify product-copy cleanup", "Preview deploy check", "Board writeback"]);
});

test("visual diff fields equal the raw trace payload fields for all 3 example runs", () => {
  for (const run of EXAMPLE_RUNS) {
    const visual = diffOf(run);
    const fromTrace = changesFromTraceText(rawTrace(run));
    assert.ok(visual.length > 0, run.id);
    assert.deepEqual(visual, fromTrace, run.id + ": diff must equal trace arguments.changes");
    assert.deepEqual(visual, run.call.arguments.changes, run.id);
    for (const c of visual) {
      const text = rawTrace(run);
      assert.ok(text.includes(JSON.stringify(c.before)), run.id + " before in trace");
      assert.ok(text.includes(JSON.stringify(c.after)), run.id + " after in trace");
    }
  }
});

test("diffOf returns copies, so the visual view cannot mutate the trace", () => {
  const d = diffOf(EXAMPLE_RUNS[0]);
  d[0].after = "tampered";
  assert.notEqual(EXAMPLE_RUNS[0].call.arguments.changes[0].after, "tampered");
});

test("receipts are built from app state: outcome + the run's diff", () => {
  const s0 = initialState();
  const a = resolveItem(s0, 0, "approved");
  assert.equal(receiptText(runOf(a.items[0]), a.items[0].status), "Approved · applied to example data · Title tote bag linen natural → Natural Linen Tote Bag, Description nice tote. linen. big size good for shopping → A roomy tote in natural linen, sized for market runs and daily carry.");
  const d = resolveItem(s0, 1, "denied");
  assert.equal(receiptText(runOf(d.items[1]), d.items[1].status), "Denied · not applied · Node.js version 22.x → 24.x");
  assert.equal(receiptParts(runOf(d.items[1]), "denied").struck, true);
  const h = resolveItem(s0, 2, "held");
  assert.equal(receiptText(runOf(h.items[2]), h.items[2].status), "Held · not applied · Status In review → Done, Note (none) → Copy approved by owner; closing.");
  assert.equal(receiptParts(runOf(h.items[2]), "held").struck, true);
  assert.equal(receiptParts(runOf(a.items[0]), "approved").struck, false);
});

test("receipts are final: a resolved item cannot be re-acted on, and receipts are append-only", () => {
  let s = initialState();
  s = resolveItem(s, 0, "denied");
  const frozen = JSON.stringify(s.items[0]);
  for (const o of ["approved", "denied", "held"] as const) {
    const again = resolveItem(s, 0, o);
    assert.equal(again, s, "resolving a resolved item returns the same state");
  }
  assert.equal(JSON.stringify(s.items[0]), frozen);
  assert.equal(isActionable(s.items[0]), false);
  s = resolveItem(s, 1, "approved");
  s = resolveItem(s, 2, "held");
  assert.deepEqual(s.items.map((i) => i.seq), [1, 2, 3]);
  assert.equal(s.resolvedCount, 3);
  assert.equal(JSON.stringify(s.items[0]), frozen, "later decisions never rewrite an earlier receipt");
});

test("announcements come from app state", () => {
  const s = resolveItem(initialState(), 1, "denied");
  assert.equal(s.announce, "Preview deploy check: Denied · not applied · Node.js version 22.x → 24.x");
});

test("re-run example queue resets every item to pending", () => {
  let s = resolveItem(resolveItem(initialState(), 0, "approved"), 2, "denied");
  s = toggleView(selectItem(s, 2));
  const r = rerunQueue();
  assert.deepEqual(r.items.map((i) => i.status), ["pending", "pending", "pending"]);
  assert.equal(r.selected, 0);
  assert.equal(r.view, "visual");
  assert.equal(r.resolvedCount, 0);
});

test("J/K and arrows move selection within bounds; T toggles view without changing selection", () => {
  let s = selectItem(initialState(), 1);
  s = toggleView(s);
  assert.equal(s.view, "trace");
  assert.equal(s.selected, 1);
  s = toggleView(s);
  assert.equal(s.view, "visual");
  assert.equal(moveSelection(s, -1).selected, 0);
  assert.equal(moveSelection(moveSelection(s, -1), -1).selected, 0);
  assert.equal(moveSelection(moveSelection(s, 1), 1).selected, 2);
});

test("key rules: Enter approves only on Approve; Esc denies; J/K/arrows/T map correctly", () => {
  assert.equal(keyAction("Enter", spot({ tag: "h2", inDetail: true })).type, "none");
  assert.equal(keyAction("Enter", null).type, "none");
  assert.equal(keyAction("Enter", spot({ tag: "button", isDeny: true })).type, "native");
  assert.equal(keyAction("Enter", spot({ tag: "button", isHold: true })).type, "native");
  assert.equal(keyAction("Enter", spot({ tag: "button" })).type, "native");
  assert.equal(keyAction("Enter", spot({ tag: "button", isApprove: true })).type, "approve");
  assert.equal(keyAction("Escape", spot({ tag: "h2" })).type, "deny");
  assert.equal(keyAction("j", null).type, "next");
  assert.equal(keyAction("K", null).type, "prev");
  assert.equal(keyAction("ArrowDown", null).type, "next");
  assert.equal(keyAction("ArrowUp", null).type, "prev");
  assert.equal(keyAction("t", null).type, "toggle");
  assert.equal(keyAction("T", null).type, "toggle");
  assert.equal(keyAction("t", null, true).type, "none");
});

/* Contrast of struck-through denied/held receipt values. axe skips line-through text, so check it explicitly. */
function token(css: string, name: string): [number, number, number] {
  const re = new RegExp("--" + name + ":\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)", "g");
  let m: RegExpExecArray | null, last: RegExpExecArray | null = null;
  while ((m = re.exec(css))) last = m;
  assert.ok(last, "token " + name);
  return [Number(last![1]), Number(last![2]), Number(last![3])];
}

test("struck-through denied values have contrast >= 4.5:1 (tokens read from the shipped CSS)", () => {
  const tokens = readFileSync(new URL("../../design-layer/tokens.css", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../app/lab/decision-inbox/decision-inbox.css", import.meta.url), "utf8");
  const rule = css.match(/\.di-receipt \.di-receipt-values\[data-struck\]\s*\{([^}]*)\}/);
  assert.ok(rule, "struck rule exists");
  assert.match(rule![1], /text-decoration:\s*line-through/);
  const fgName = rule![1].match(/(?:^|[^-])color:\s*var\(--([\w-]+)\)/)![1];
  const bgBlock = css.match(/\.di-receipt-line\s*\{([^}]*)\}/)![1];
  const bgName = bgBlock.match(/background:\s*var\(--([\w-]+)\)/)![1];
  const fg = token(tokens, fgName), bg = token(tokens, bgName);
  assert.ok(fg[1] <= 0.02 && bg[1] <= 0.02, "chroma <= 0.02");
  const ratio = contrastRatio(oklchToRgb(...fg), oklchToRgb(...bg));
  console.log("struck denied contrast (" + fgName + " on " + bgName + "): " + ratio.toFixed(2) + ":1");
  assert.ok(ratio >= 4.5, "contrast " + ratio.toFixed(2));
  // The strike line itself is drawn in the same colour, so it cannot wash the text out below the floor.
  assert.match(rule![1], /text-decoration-color:\s*var\(--muted\)/);
});

test("no dashed outlines and focus ring is monochrome platinum in the inbox CSS", () => {
  const css = readFileSync(new URL("../../app/lab/decision-inbox/decision-inbox.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /dashed/);
  assert.match(css, /outline:\s*2px solid oklch\(0\.9 0 0\)/);
  assert.doesNotMatch(css, /@keyframes/);
  for (const m of css.matchAll(/animation:\s*([^;]+);/g)) assert.match(m[1], /^none/, "no animation: " + m[1]);
});

test("resolved items show the read-only raw trace under the receipt only while Raw trace is active", () => {
  let s = initialState();
  s = resolveItem(s, 0, "approved");
  s = resolveItem(s, 1, "denied");
  s = resolveItem(s, 2, "held");
  for (const it of s.items) {
    assert.equal(showResolvedTrace(it.status, "visual"), false, it.runId + " visual: receipt only");
    assert.equal(showResolvedTrace(it.status, "trace"), true, it.runId + " trace: trace under receipt");
  }
  // Pending items never use the resolved-trace slot (they swap the recap for the trace inside the card).
  assert.equal(showResolvedTrace("pending", "trace"), false);
  assert.equal(showResolvedTrace("pending", "visual"), false);

  // T on a resolved item toggles the trace without changing the selection, outcome or receipt.
  let r = selectItem(s, 1);
  const frozen = JSON.stringify(r.items);
  assert.equal(keyAction("t", spot({ tag: "div" })).type, "toggle");
  r = toggleView(r);
  assert.equal(r.view, "trace");
  assert.equal(r.selected, 1);
  assert.equal(showResolvedTrace(r.items[r.selected].status, r.view), true);
  r = toggleView(r);
  assert.equal(r.view, "visual");
  assert.equal(showResolvedTrace(r.items[r.selected].status, r.view), false);
  assert.equal(JSON.stringify(r.items), frozen, "toggling views never changes a receipt");
});

test("component: ResolvedReceipt stays final, and the trace under it reuses the read-only trace block", () => {
  const src = readFileSync(new URL("../../app/lab/decision-inbox/decision-inbox.tsx", import.meta.url), "utf8");
  assert.match(src, /showResolvedTrace\(selected\.status, ui\.view\) && <ReadOnlyTrace run=\{run\} underReceipt \/>/);
  const receipt = src.slice(src.indexOf("function ResolvedReceipt("));
  assert.doesNotMatch(receipt, /<button|aria-expanded|<details|onClick/, "receipt has no buttons or expanders");
  const trace = src.slice(src.indexOf("function ReadOnlyTrace("), src.indexOf("function ResolvedReceipt("));
  assert.doesNotMatch(trace, /<button|<input|<textarea|contentEditable|onClick/, "trace block is text only");
});
