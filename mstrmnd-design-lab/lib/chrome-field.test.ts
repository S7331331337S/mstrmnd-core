import test from "node:test";
import assert from "node:assert/strict";
import {
  CHROME_FIELD_DEFAULTS,
  CHROME_FIELD_PARAMS,
  CHROME_FIELD_PARAM_KEYS,
  chromeFieldGlsl,
  chromeFieldShaderParams,
  chromeFieldWgsl,
  resolveChromeField,
} from "../chrome-field/chrome-field-source.ts";
import { SHADER_LIMITS, glslPrelude, wgslPrelude } from "./shader/spec.ts";

// The shader hosts (ChromeField, Light Field, the exported component) never declare uniforms by hand:
// they take the keys from CHROME_FIELD_PARAMS. These checks fail when the shader reads a uniform that
// the param list does not declare, which is exactly what makes a page silently fall back to the still.
const BUILTIN_GLSL = new Set(["time", "resolution", "mouse"]);

test("every GLSL u_* uniform the shader reads is declared by the generated prelude", () => {
  const src = chromeFieldGlsl();
  const declared = new Set([...glslPrelude(CHROME_FIELD_PARAM_KEYS).matchAll(/uniform \w+ u_(\w+);/g)].map((m) => m[1]));
  const used = new Set([...src.matchAll(/\bu_(\w+)/g)].map((m) => m[1]));
  for (const k of used) assert.ok(declared.has(k) || BUILTIN_GLSL.has(k), `GLSL reads u_${k} but it is not declared; add it to CHROME_FIELD_PARAMS`);
  for (const k of CHROME_FIELD_PARAM_KEYS) assert.ok(used.has(k), `param ${k} is declared but never read in GLSL`);
});

test("every WGSL u.* field the shader reads exists in the generated uniform struct", () => {
  const src = chromeFieldWgsl();
  const fields = new Set([...wgslPrelude(CHROME_FIELD_PARAM_KEYS).matchAll(/^\s+(\w+): (?:f32|vec2f),$/gm)].map((m) => m[1]));
  const used = new Set([...src.matchAll(/\bu\.(\w+)/g)].map((m) => m[1]));
  for (const k of used) assert.ok(fields.has(k), `WGSL reads u.${k} but the uniform struct has no such field`);
  for (const k of CHROME_FIELD_PARAM_KEYS) assert.ok(used.has(k), `param ${k} is declared but never read in WGSL`);
});

test("param list, defaults and resolver stay in sync and within the shader limit", () => {
  assert.ok(CHROME_FIELD_PARAMS.length <= SHADER_LIMITS.params, `at most ${SHADER_LIMITS.params} params`);
  assert.deepEqual([...CHROME_FIELD_PARAM_KEYS].sort(), Object.keys(CHROME_FIELD_DEFAULTS).sort());
  const r = resolveChromeField();
  assert.deepEqual(r, { ...CHROME_FIELD_DEFAULTS });
  for (const p of chromeFieldShaderParams(r)) assert.equal(p.value, CHROME_FIELD_DEFAULTS[p.key]);
});

test("soften is off by default and clamps to 0..1", () => {
  assert.equal(CHROME_FIELD_DEFAULTS.soften, 0);
  assert.equal(resolveChromeField({ soften: 5 }).soften, 1);
  assert.equal(resolveChromeField({ soften: -1 }).soften, 0);
});
