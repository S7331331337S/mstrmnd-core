import test from "node:test";
import assert from "node:assert/strict";
import { GENUI, chartDomain, chartTicks, formatCell, isGenUi, parseGenUi } from "../lib/genui";

test("every genUI tool has a strict schema and an object root", () => {
  for (const [name, schema] of Object.entries(GENUI)) {
    assert.equal(isGenUi(name), true);
    const json = schema.toJSONSchema() as { type?: string };
    assert.equal(json.type, "object", `${name} schema root must be an object for every provider`);
  }
  assert.equal(isGenUi("bash"), false);
  assert.equal(isGenUi("__proto__"), false);
});

test("parses the tool output wrapper and rejects malformed specs", () => {
  const spec = { kind: "bar", labels: ["Q1", "Q2"], series: [{ name: "Revenue", values: [10, 12] }] };
  assert.deepEqual(parseGenUi("show_chart", { ui: "show_chart", rendered: true, spec }), { ok: true, spec });
  assert.equal(parseGenUi("show_chart", { spec: { ...spec, kind: "pie" } }).ok, false);
  assert.equal(parseGenUi("show_chart", { spec: { ...spec, series: [{ name: "x", values: [Number.NaN] }] } }).ok, false);
  assert.equal(parseGenUi("not_a_component", { spec }).ok, false);
});

test("links accept only http(s) URLs (no javascript:, data: or relative)", () => {
  const ok = parseGenUi("show_links", { spec: { links: [{ url: "https://vercel.com/docs", title: "Docs" }] } });
  assert.equal(ok.ok, true);
  for (const url of ["javascript:alert(1)", "data:text/html,<b>x</b>", "/api/attachments/x", "ftp://x.y/z"]) {
    assert.equal(parseGenUi("show_links", { spec: { links: [{ url, title: "x" }] } }).ok, false, url);
  }
});

test("limits keep payloads bounded", () => {
  const cols = Array.from({ length: 13 }, (_, i) => ({ key: `c${i}`, label: `C${i}` }));
  assert.equal(parseGenUi("show_table", { spec: { columns: cols, rows: [] } }).ok, false);
  const opts = [{ id: "a", label: "A" }];
  assert.equal(parseGenUi("ask_choices", { spec: { prompt: "Pick", options: opts } }).ok, false, "needs 2+ options");
  const plan = parseGenUi("show_plan", { spec: { steps: [{ title: "Draft" }] } });
  assert.deepEqual(plan.ok && (plan.spec as { steps: Array<{ status: string }> }).steps[0].status, "todo");
});

test("cell formatting and chart domains", () => {
  assert.equal(formatCell(1234.5, "currency"), "$1,234.50");
  assert.equal(formatCell(0.125, "percent"), "12.5%");
  assert.equal(formatCell(null), "—");
  assert.equal(formatCell(true), "Yes");
  assert.equal(formatCell("<b>x</b>"), "<b>x</b>", "rendered as a text node, never HTML");
  assert.deepEqual(chartTicks([3, 5, 9], "bar"), [0, 5, 10]);
  assert.deepEqual(chartTicks([18, 48.2], "bar"), [0, 20, 40, 60]);
  assert.deepEqual(chartTicks([3, 5, 9], "line"), [2, 4, 6, 8, 10]);
  assert.deepEqual(chartDomain([4, 4], "line"), [2, 8]);
  assert.deepEqual(chartTicks([-5, 12], "bar"), [-10, 0, 10, 20]);
});
