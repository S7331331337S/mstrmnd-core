import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const loopCss = readFileSync(resolve(root, "app/design-layer/loop.css"), "utf8");
const labLoop = readFileSync(resolve(root, "../mstrmnd-design-lab/design-layer/loop.css"), "utf8");
const knob = readFileSync(resolve(root, "app/_components/controls/knob.tsx"), "utf8");

/** Pull top-level conic-gradient(...) blocks, respecting nested parentheses. */
function conics(src: string): string[] {
  const out: string[] = [];
  const needle = "conic-gradient(";
  let i = 0;
  while ((i = src.indexOf(needle, i)) !== -1) {
    let depth = 0;
    let j = i + needle.length - 1;
    for (; j < src.length; j++) {
      if (src[j] === "(") depth++;
      else if (src[j] === ")") {
        depth--;
        if (depth === 0) {
          out.push(src.slice(i, j + 1));
          break;
        }
      }
    }
    i = j + 1;
  }
  return out;
}

/** First and last colour stops, ignoring `from …` and interpolation hints. */
function ends(block: string): [string, string] {
  const inner = block.slice(block.indexOf("(") + 1, block.lastIndexOf(")"));
  const parts: string[] = [];
  let buf = "";
  let depth = 0;
  for (const ch of inner) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(buf.trim());
      buf = "";
    } else buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  const stops = parts.filter((p) => !/^from\b/i.test(p) && !/^in\s+/i.test(p));
  const token = (s: string) => s.replace(/\s+\d[\d.%]*$/, "").trim();
  return [token(stops[0]), token(stops[stops.length - 1])];
}

test("loop.css is mirrored in the design lab and registers a CSS --angle", () => {
  assert.equal(loopCss, labLoop, "core and lab loop.css must stay in lockstep");
  assert.match(loopCss, /@property --angle/);
  assert.match(loopCss, /syntax:\s*"<angle>"/);
  assert.match(loopCss, /@keyframes spin-angle/);
  assert.match(loopCss, /to\s*\{\s*--angle:\s*360deg/);
  assert.match(loopCss, /animation:\s*spin-angle [^;]*linear infinite/);
  assert.match(loopCss, /prefers-reduced-motion:\s*reduce/);
  assert.match(loopCss, /animation:\s*none !important/);
});

test("every looping conic closes: the last stop equals the first", () => {
  const blocks = [...conics(loopCss), ...conics(knob)];
  assert.ok(blocks.length >= 4, `expected several conics, got ${blocks.length}`);
  for (const b of blocks) {
    const [a, z] = ends(b);
    assert.ok(a.length > 0 && z.length > 0, b.slice(0, 80));
    assert.equal(z, a, `open join in:\n${b}`);
  }
});

test("panning linear ramps are two closed periods at 200% width", () => {
  assert.match(loopCss, /background-size:\s*200% 100%/);
  const m = loopCss.match(/linear-gradient\(([\s\S]*?)\);/);
  assert.ok(m);
  const stops = m[1]
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("var(--spectrum"));
  assert.equal(stops[0], "var(--spectrum-1)");
  assert.equal(stops[stops.length - 1], "var(--spectrum-1)");
  assert.equal(stops.filter((s) => s === "var(--spectrum-1)").length, 3, "start, mid-join, end");
});

test("time is a circle: a field of sin θ and cos θ matches at 0 and 2π", () => {
  const field = (u: number, v: number, theta: number) =>
    0.5 + 0.5 * Math.sin(u * 8 + Math.cos(theta) * 1.4) * Math.cos(v * 8 + Math.sin(theta) * 1.4);
  const at = (theta: number) => field(0.2, -0.1, theta);
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-12;
  assert.ok(close(at(0), at(Math.PI * 2)), "one turn returns to the start");
  assert.ok(close(at(0), at(Math.PI * 4)), "two turns also return to the start");
  assert.ok(!close(at(0), at(Math.PI)), "halfway around is a different frame");
});
