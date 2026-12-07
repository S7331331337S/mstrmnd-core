import { test } from "node:test";
import assert from "node:assert/strict";
import type { MemoryNode } from "@mstrmnd/schemas";
import { EchoProvider, OpenAICompatibleProvider, assertEmbeddings } from "./model-provider";
import { VectorEngine, cosineSimilarity, type EmbeddingProvider } from "./vector-engine";
import { MemoryEngine } from "./memory-engine";
import { localProvenance, resolveScope } from "./operator-scope";

function countingProvider(model = "test/model") {
  const calls: string[][] = [];
  const echo = new EchoProvider();
  const provider: EmbeddingProvider = {
    id: "counting",
    embeddingModel: model,
    async embed(values) {
      calls.push(values);
      return echo.embed(values);
    },
  };
  return { provider, calls };
}

test("embed returns a non-empty vector tagged with its model", async () => {
  const engine = new VectorEngine(new EchoProvider());
  const { vector, model, input } = await engine.embed("hello world");
  assert.equal(input, "hello world");
  assert.equal(model, "echo/hashed-bow-256");
  assert.equal(vector.length, 256);
  assert.ok(vector.some((x) => x > 0));
});

test("provider without embed() fails closed", async () => {
  const engine = new VectorEngine({ id: "chat-only" });
  await assert.rejects(engine.embed("x"), /does not support embeddings/);
});

test("embedMany batches and preserves order", async () => {
  const { provider, calls } = countingProvider();
  const engine = new VectorEngine(provider, { batchSize: 2 });
  const out = await engine.embedMany(["a", "b", "c"]);
  assert.deepEqual(out.map((e) => e.input), ["a", "b", "c"]);
  assert.deepEqual(calls.map((c) => c.length), [2, 1]);
});

test("sync only re-embeds new or changed documents and drops removed ids", async () => {
  const { provider, calls } = countingProvider();
  const engine = new VectorEngine(provider);
  assert.equal(await engine.sync([{ id: "a", text: "alpha" }, { id: "b", text: "beta" }]), 2);
  assert.equal(await engine.sync([{ id: "a", text: "alpha" }, { id: "b", text: "beta" }]), 0);
  assert.equal(await engine.sync([{ id: "a", text: "alpha 2" }]), 1);
  assert.equal(engine.size, 1);
  assert.equal(calls.length, 2);
});

test("query ranks by cosine similarity", async () => {
  const engine = new VectorEngine(new EchoProvider());
  await engine.sync([
    { id: "cats", text: "cats purr and chase mice" },
    { id: "rust", text: "rust borrow checker lifetimes" },
  ]);
  const [top] = await engine.query("why do cats chase mice");
  assert.equal(top.id, "cats");
  assert.ok(top.score > 0);
});

test("changing embedding model invalidates the index", async () => {
  let model = "m1";
  const echo = new EchoProvider();
  const provider: EmbeddingProvider = {
    id: "switchable",
    get embeddingModel() {
      return model;
    },
    embed: (v) => echo.embed(v),
  };
  const engine = new VectorEngine(provider);
  await engine.sync([{ id: "a", text: "alpha" }]);
  model = "m2";
  assert.equal(await engine.sync([{ id: "a", text: "alpha" }]), 1);
});

test("cosineSimilarity handles zero vectors and length mismatch", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([0, 0], [1, 0]), 0);
  assert.throws(() => cosineSimilarity([1], [1, 2]), /equal length/);
});

test("assertEmbeddings rejects malformed provider output", () => {
  assert.throws(() => assertEmbeddings([[1]], 2, "p"), /1 embeddings for 2/);
  assert.throws(() => assertEmbeddings([[Number.NaN]], 1, "p"), /malformed/);
  assert.throws(() => assertEmbeddings([[1], [1, 2]], 2, "p"), /inconsistent/);
  assert.throws(() => assertEmbeddings([[]], 1, "p"), /malformed/);
});

test("OpenAI-compatible embed posts to /embeddings and orders by index", async () => {
  const realFetch = globalThis.fetch;
  let seen: { url: string; body: { model: string; input: string[] } } | undefined;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen = { url, body: JSON.parse(String(init.body)) };
    return new Response(
      JSON.stringify({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      }),
      { status: 200 }
    );
  }) as typeof fetch;
  try {
    const p = new OpenAICompatibleProvider({
      apiKey: "k",
      baseUrl: "https://example.test/v1",
      embeddingModel: "emb-x",
    });
    const vectors = await p.embed(["first", "second"]);
    assert.equal(seen?.url, "https://example.test/v1/embeddings");
    assert.deepEqual(seen?.body, { model: "emb-x", input: ["first", "second"] });
    assert.deepEqual(vectors, [[1, 0], [0, 1]]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("MemoryEngine.semanticSearch ranks memories via embeddings", async () => {
  const memory = new MemoryEngine();
  const node = (id: string, title: string, content: string): MemoryNode => ({
    id,
    type: "memory",
    title,
    content,
    confidence: 1,
    relationships: [],
    scope: resolveScope(),
    provenance: localProvenance("test", { adapter: "test", sourcePath: id }),
  });
  memory.store(node("garden.md", "Garden", "tomatoes need sun and water"));
  memory.store(node("deploy.md", "Deploy", "vercel deploy pipeline and preview builds"));

  const { memories, scores } = await memory.semanticSearch(
    "how to water tomatoes",
    new VectorEngine(new EchoProvider())
  );
  assert.equal(memories[0].id, "garden.md");
  assert.equal(scores.length, 2);
  assert.ok(scores[0].score >= scores[1].score);
});
