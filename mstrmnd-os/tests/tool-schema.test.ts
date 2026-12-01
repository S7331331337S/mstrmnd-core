/**
 * Regression tests for the P0 "Invalid schema for function 'vgpu_docs' ...
 * got 'type: \"None\"'" outage on core.mstrmnd.dev.
 *
 * Run: pnpm test:tools  (tsx --test tests/*.test.ts)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createOpenAI } from "@ai-sdk/openai";
import { generateText, jsonSchema, tool } from "ai";
import {
  guardToolParams,
  normalizeToolInputSchema,
  withToolSchemaGuard,
} from "../agent/lib/tool-schema";

const ROOT = path.resolve(import.meta.dirname, "..");

type Json = Record<string, unknown>;

/* --------------------------- normalizer unit tests --------------------------- */

test("missing schema becomes an empty object schema", () => {
  for (const input of [undefined, null]) {
    const r = normalizeToolInputSchema(input);
    assert.ok(r.ok);
    assert.deepEqual(r.schema, { type: "object", properties: {} });
  }
});

test('type "None" / null / "null" becomes an empty object schema', () => {
  for (const input of [{ type: "None" }, { type: null }, { type: "null" }]) {
    const r = normalizeToolInputSchema(input);
    assert.ok(r.ok, JSON.stringify(input));
    assert.deepEqual(r.schema, { type: "object", properties: {} });
  }
});

test("empty {} becomes an empty object schema", () => {
  const r = normalizeToolInputSchema({});
  assert.ok(r.ok);
  assert.deepEqual(r.schema, { type: "object", properties: {} });
});

test("valid object schema is returned untouched (same reference)", () => {
  const schema = {
    type: "object",
    properties: { q: { type: "string" } },
    required: ["q"],
    additionalProperties: false,
  };
  const r = normalizeToolInputSchema(schema);
  assert.ok(r.ok);
  assert.equal(r.changed, false);
  assert.equal(r.schema, schema);
});

test("root oneOf of objects is flattened; discriminator becomes a required enum", () => {
  const r = normalizeToolInputSchema({
    oneOf: [
      { type: "object", properties: { operation: { type: "string", const: "search" }, query: { type: "string" } }, required: ["operation", "query"], additionalProperties: false },
      { type: "object", properties: { operation: { type: "string", const: "read" }, target: { type: "string" } }, required: ["operation", "target"], additionalProperties: false },
    ],
  });
  assert.ok(r.ok);
  assert.equal(r.schema.type, "object");
  assert.equal(r.schema.oneOf, undefined);
  const props = r.schema.properties as Json;
  assert.deepEqual(props.operation, { type: "string", enum: ["search", "read"] });
  assert.deepEqual(Object.keys(props).sort(), ["operation", "query", "target"]);
  assert.deepEqual(r.schema.required, ["operation"]);
  assert.equal(r.schema.additionalProperties, false);
});

test("a property defined differently per branch is advertised as anyOf of every variant", () => {
  const r = normalizeToolInputSchema({
    oneOf: [
      { type: "object", properties: { op: { const: "search" }, limit: { type: "integer", maximum: 50 } }, required: ["op"] },
      { type: "object", properties: { op: { const: "read" }, limit: { type: "integer", maximum: 65536 } }, required: ["op"] },
      { type: "object", properties: { op: { const: "list" }, limit: { type: "integer", maximum: 50 } }, required: ["op"] },
    ],
  });
  assert.ok(r.ok);
  const limit = (r.schema.properties as Json).limit as Json;
  assert.deepEqual(limit, { anyOf: [{ type: "integer", maximum: 50 }, { type: "integer", maximum: 65536 }] });
});

test("mixed const + plain variants for one key keep the plain variant (no enum overwrite)", () => {
  const r = normalizeToolInputSchema({
    oneOf: [
      { type: "object", properties: { mode: { type: "string", const: "fast" }, q: { type: "string" } }, required: ["mode"] },
      { type: "object", properties: { mode: { type: "string", description: "any free-form mode" }, q: { type: "string" } }, required: ["mode"] },
    ],
  });
  assert.ok(r.ok);
  const mode = (r.schema.properties as Json).mode as Json;
  assert.equal(mode.enum, undefined, "plain variant must not be collapsed into an enum");
  assert.deepEqual(mode.anyOf, [
    { type: "string", const: "fast" },
    { type: "string", description: "any free-form mode" },
  ]);
  assert.equal(mode.description, "any free-form mode");
  // Order of branches must not matter.
  const flipped = normalizeToolInputSchema({
    oneOf: [
      { type: "object", properties: { mode: { type: "string" } } },
      { type: "object", properties: { mode: { type: "string", const: "fast" } } },
    ],
  });
  assert.ok(flipped.ok);
  const fm = (flipped.schema.properties as Json).mode as Json;
  assert.equal(fm.enum, undefined);
  assert.deepEqual(fm.anyOf, [{ type: "string" }, { type: "string", const: "fast" }]);
});

test("all-const variants still collapse to an enum (single-value enums count as const)", () => {
  const r = normalizeToolInputSchema({
    anyOf: [
      { type: "object", properties: { op: { const: "a" } } },
      { type: "object", properties: { op: { type: "string", enum: ["b"] } } },
      { type: "object", properties: { op: { const: "a" } } },
    ],
  });
  assert.ok(r.ok);
  assert.deepEqual((r.schema.properties as Json).op, { type: "string", enum: ["a", "b"] });
});

test("const variants of incompatible types are not collapsed into a typed enum", () => {
  const r = normalizeToolInputSchema({
    oneOf: [
      { type: "object", properties: { v: { const: "a" } } },
      { type: "object", properties: { v: { const: 1 } } },
    ],
  });
  assert.ok(r.ok);
  assert.deepEqual((r.schema.properties as Json).v, { anyOf: [{ const: "a" }, { const: 1 }] });
});

test("unrecoverable roots are rejected", () => {
  for (const input of [
    { type: "string" },
    { type: "array", items: { type: "string" } },
    { anyOf: [{ type: "object", properties: {} }, { type: "string" }] },
    "not a schema",
  ]) {
    assert.equal(normalizeToolInputSchema(input).ok, false, JSON.stringify(input));
  }
});

/* ------------------------ provider-boundary middleware ----------------------- */

test("guardToolParams normalizes bad tools, drops unrecoverable ones, keeps good ones", () => {
  const good = { type: "function", name: "good", inputSchema: { type: "object", properties: {} } };
  const params = {
    tools: [
      good,
      { type: "function", name: "none", inputSchema: { type: "None" } },
      { type: "function", name: "missing" },
      { type: "function", name: "prim", inputSchema: { type: "string" } },
      { type: "provider", id: "openai.web_search", name: "web_search", args: {} },
    ],
    toolChoice: { type: "tool", toolName: "prim" },
  };
  const out = guardToolParams(params) as typeof params;
  const names = out.tools.map((t) => t.name);
  assert.deepEqual(names, ["good", "none", "missing", "web_search"]);
  assert.equal(out.tools[0], good);
  assert.deepEqual((out.tools[1] as Json).inputSchema, { type: "object", properties: {} });
  assert.deepEqual(out.toolChoice, { type: "auto" });
});

test("OpenAI request body only carries object-root tool parameters (mocked fetch)", async () => {
  let body: Json | undefined;
  const openai = createOpenAI({
    apiKey: "test-key",
    fetch: async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ error: { message: "stop after capture" } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    },
  });
  const model = withToolSchemaGuard(openai("gpt-4o"));
  const vgpuLike = jsonSchema({
    oneOf: [
      { type: "object", properties: { operation: { type: "string", const: "search" }, query: { type: "string" } }, required: ["operation", "query"], additionalProperties: false },
      { type: "object", properties: { operation: { type: "string", const: "read" }, target: { type: "string" } }, required: ["operation", "target"], additionalProperties: false },
    ],
  } as never);

  await generateText({
    model,
    prompt: "test",
    maxRetries: 0,
    tools: {
      vgpu_docs: tool({ description: "union root", inputSchema: vgpuLike }),
      empty: tool({ description: "empty", inputSchema: jsonSchema({} as never) }),
      none: tool({ description: "None", inputSchema: jsonSchema({ type: "None" } as never) }),
      prim: tool({ description: "primitive root", inputSchema: jsonSchema({ type: "string" } as never) }),
      ok: tool({ description: "valid", inputSchema: jsonSchema({ type: "object", properties: { q: { type: "string" } }, required: ["q"] }) }),
    },
  }).catch(() => undefined);

  assert.ok(body, "request was sent to the provider");
  const tools = body.tools as Json[];
  const byName = Object.fromEntries(tools.map((t) => [t.name ?? (t.function as Json)?.name, t]));
  assert.deepEqual(Object.keys(byName).sort(), ["empty", "none", "ok", "vgpu_docs"]);
  for (const t of tools) {
    const params = (t.parameters ?? (t.function as Json)?.parameters) as Json;
    assert.equal(params.type, "object", `tool ${String(t.name)} has object root`);
    assert.equal(params.oneOf, undefined);
    assert.equal(params.anyOf, undefined);
  }
});

/* ---------------- authored tools through eve's real serializer ---------------- */

const TOOL_FILE = /\.(ts|tsx|mts)$/;
const NOT_A_TOOL = /\.(test\.(ts|tsx|mts)|d\.ts)$/;

/** Every tool source file under any `tools/` dir in agent/ (recursive). Sorted, deterministic. */
function toolFiles(): string[] {
  const out: string[] = [];
  const collect = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(full);
      else if (TOOL_FILE.test(entry.name) && !NOT_A_TOOL.test(entry.name)) out.push(full);
    }
  };
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (entry.name === "tools") collect(full);
      else walk(full);
    }
  };
  walk(path.join(ROOT, "agent"));
  return out.sort();
}

// Known schema-less stubs: `export default disableTool()` turns off an eve
// built-in, so there is no inputSchema to serialize. Any OTHER file under a
// tools/ dir without an inputSchema fails the test below instead of being
// skipped silently. Note: this is a static scan of authored files only; tools
// that eve or MCP register at runtime are covered by the provider-boundary guard.
const SCHEMALESS_STUBS = ["bash.ts", "edit_file.ts", "read_file.ts", "write_file.ts"].map((f) =>
  path.join("agent", "tools", f),
);
// defineDynamic tool files: the default export is a resolver, so the schemas
// are checked on the modules that define the tools they return.
const DYNAMIC_TOOL_FILES: Record<string, string> = {
  [path.join("agent", "tools", "grok_bot.ts")]: path.join("agent", "lib", "grok-bot-tools.ts"),
};

async function eveSchema(): Promise<{
  serializeModelInputSchema: (s: unknown) => Json | null | undefined;
  toInputSchema: (s: unknown) => unknown;
}> {
  // eve does not export its serializer publicly; load the exact module the
  // compiler uses (`modelInputSchemaOf` = serializeModelInputSchema(toInputSchema(..))).
  const file = path.join(ROOT, "node_modules/eve/dist/src/tools/schema.js");
  assert.ok(existsSync(file), "eve tools/schema.js present");
  return import(pathToFileURL(file).href);
}

test("every authored tool serializes (via eve) to an object-root schema", async () => {
  const { serializeModelInputSchema, toInputSchema } = await eveSchema();
  const files = toolFiles();
  const rels = files.map((f) => path.relative(ROOT, f));
  for (const name of ["vgpu_docs.ts", "vgpu_examples.ts", "execute_code.ts"]) {
    assert.ok(rels.includes(path.join("agent", "tools", name)), `${name} discovered under agent/tools`);
  }

  const checked: string[] = [];
  const stubs: string[] = [];
  const unexpected: string[] = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const mod = await import(pathToFileURL(file).href);
    const def = mod.default as { inputSchema?: unknown } | undefined;
    if (DYNAMIC_TOOL_FILES[rel]) {
      const lib = await import(pathToFileURL(path.join(ROOT, DYNAMIC_TOOL_FILES[rel])).href);
      const defs = Object.values(lib).filter((v): v is { inputSchema: unknown } => !!v && typeof v === "object" && "inputSchema" in v);
      assert.ok(defs.length > 0, `${rel}: dynamic tools found`);
      for (const d of defs) {
        const schema = serializeModelInputSchema(toInputSchema(d.inputSchema));
        assert.equal(schema?.type, "object", `${rel}: dynamic tool root type is object`);
      }
      checked.push(rel);
      continue;
    }
    if (!def || def.inputSchema === undefined) {
      if (SCHEMALESS_STUBS.includes(rel)) stubs.push(rel);
      else unexpected.push(rel);
      continue;
    }
    const schema = serializeModelInputSchema(toInputSchema(def.inputSchema));
    assert.ok(schema, `${rel}: serialized schema`);
    assert.equal(schema.type, "object", `${rel}: root type is object`);
    assert.equal(schema.oneOf, undefined, `${rel}: no root oneOf`);
    assert.equal(schema.anyOf, undefined, `${rel}: no root anyOf`);
    checked.push(rel);
  }
  assert.deepEqual(unexpected, [], `tool files with no inputSchema that are not allowlisted stubs: ${unexpected.join(", ")}`);
  assert.deepEqual(stubs, [...SCHEMALESS_STUBS].sort(), "every allowlisted stub exists and is still schema-less");
  assert.equal(checked.length + stubs.length, files.length);
  assert.ok(checked.length > 0, "no tools were checked");
});

async function validate(file: string, value: unknown) {
  const mod = await import(pathToFileURL(path.join(ROOT, "agent/tools", file)).href);
  const std = (mod.default.inputSchema as { "~standard": { validate: (v: unknown) => unknown } })["~standard"];
  return (await std.validate(value)) as { value?: unknown; issues?: unknown[] };
}

test("vgpu_docs: advertised schema is flat, runtime validation keeps the union", async () => {
  const { serializeModelInputSchema, toInputSchema } = await eveSchema();
  const mod = await import(pathToFileURL(path.join(ROOT, "agent/tools/vgpu_docs.ts")).href);
  const schema = serializeModelInputSchema(toInputSchema(mod.default.inputSchema)) as Json;
  const op = (schema.properties as Json).operation as Json;
  assert.deepEqual(op.enum, ["search", "read", "resolve", "list", "grep", "symbols"]);
  assert.deepEqual(schema.required, ["operation"]);

  assert.equal((await validate("vgpu_docs.ts", { operation: "search", query: "pipeline" })).issues, undefined);
  assert.equal((await validate("vgpu_docs.ts", { operation: "read", target: "/guide/canvas" })).issues, undefined);
  assert.ok((await validate("vgpu_docs.ts", { operation: "search" })).issues?.length, "search needs query");
  assert.ok((await validate("vgpu_docs.ts", { operation: "delete", query: "x" })).issues?.length, "unknown op");
  assert.ok((await validate("vgpu_docs.ts", {})).issues?.length, "operation required");
});

test("vgpu_examples: advertised schema is flat, runtime validation keeps the union", async () => {
  const { serializeModelInputSchema, toInputSchema } = await eveSchema();
  const mod = await import(pathToFileURL(path.join(ROOT, "agent/tools/vgpu_examples.ts")).href);
  const schema = serializeModelInputSchema(toInputSchema(mod.default.inputSchema)) as Json;
  assert.equal(schema.type, "object");
  assert.deepEqual(((schema.properties as Json).operation as Json).enum, ["search", "show", "read"]);
  const limit = (schema.properties as Json).limit as Json;
  const maxima = (limit.anyOf as Json[]).map((v) => v.maximum).sort((a, b) => Number(a) - Number(b));
  assert.deepEqual(maxima, [50, 65536], "read's larger limit is still advertised");

  assert.equal((await validate("vgpu_examples.ts", { operation: "show", id: "hello-triangle" })).issues, undefined);
  assert.ok((await validate("vgpu_examples.ts", { operation: "show", id: "Bad ID!" })).issues?.length, "id regex");
  assert.ok((await validate("vgpu_examples.ts", { operation: "read", id: "hello-triangle" })).issues?.length, "read needs path");
});

test("safety net alone: a raw z.discriminatedUnion serialized by eve is fixed at the provider boundary", async () => {
  const { z } = await import("zod");
  const { serializeModelInputSchema, toInputSchema } = await eveSchema();
  const raw = z.discriminatedUnion("op", [
    z.object({ op: z.literal("a"), x: z.string() }),
    z.object({ op: z.literal("b"), y: z.number() }),
  ]);
  const serialized = serializeModelInputSchema(toInputSchema(raw)) as Json;
  assert.equal(serialized.type, undefined, "eve 1.0.2 emits an untyped root for unions (the bug)");
  assert.ok(Array.isArray(serialized.oneOf));
  const out = guardToolParams({ tools: [{ type: "function", name: "raw_union", inputSchema: serialized }] });
  const fixed = (out.tools as Json[])[0].inputSchema as Json;
  assert.equal(fixed.type, "object");
  assert.deepEqual(((fixed.properties as Json).op as Json).enum, ["a", "b"]);
});
