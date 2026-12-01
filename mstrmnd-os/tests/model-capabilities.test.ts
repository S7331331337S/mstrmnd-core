import test from "node:test";
import assert from "node:assert/strict";
import { canRead, modelCaps, needFor } from "../lib/model-capabilities";
import { guardAttachments } from "../agent/lib/attachment-guard";

test("primary model reads images and PDFs; the configured fallback is text-only", () => {
  // From the AI Gateway catalog: gemini-2.5-flash tags vision + file-input; gpt-oss-120b has neither.
  assert.deepEqual(modelCaps("google/gemini-2.5-flash"), { images: true, pdfs: true });
  assert.deepEqual(modelCaps("openai/gpt-oss-120b"), { images: false, pdfs: false });
  assert.equal(modelCaps("anthropic/claude-opus-4.1").pdfs, true);
  assert.deepEqual(modelCaps("xai/grok-4"), { images: true, pdfs: false });
  assert.deepEqual(modelCaps("some/unknown-model"), { images: false, pdfs: false }, "unknown is treated as text-only");
  assert.equal(canRead(modelCaps("openai/gpt-oss-120b"), needFor(["text/csv"])), true);
  assert.equal(canRead(modelCaps("openai/gpt-oss-120b"), needFor(["image/png"])), false);
});

const prompt = () => [
  { role: "system", content: "You are Maestro." },
  {
    role: "user",
    content: [
      { type: "text", text: "What is in these?" },
      { type: "file", mediaType: "image/png", filename: "chart.png", data: "iVBORw0KGgo=" },
      { type: "file", mediaType: "application/pdf", filename: "deck.pdf", data: "JVBERi0=" },
      { type: "text", text: "Attached file /workspace/.eve/attachments/abc/leads.csv (text/csv)" },
    ],
  },
];

test("multimodal primary: parts kept, text-only gateway fallbacks dropped for the call", () => {
  const r = guardAttachments({ prompt: prompt(), providerOptions: { gateway: { models: ["openai/gpt-oss-120b"] } } }, "google/gemini-2.5-flash", ["openai/gpt-oss-120b", "openai/gpt-5-mini"]);
  assert.equal(r.replaced, 0);
  const user = (r.params.prompt as Array<{ content: unknown }>)[1].content as Array<{ type: string }>;
  assert.equal(user.filter((p) => p.type === "file").length, 2);
  assert.deepEqual((r.params.providerOptions as { gateway: { models: string[] } }).gateway.models, ["openai/gpt-5-mini"]);
});

test("text-only model: image/PDF parts become a clear note, text labels stay", () => {
  const r = guardAttachments({ prompt: prompt() }, "openai/gpt-oss-120b", []);
  assert.equal(r.replaced, 2);
  const user = (r.params.prompt as Array<{ content: unknown }>)[1].content as Array<{ type: string; text?: string }>;
  assert.equal(user.some((p) => p.type === "file"), false);
  assert.match(user[1].text!, /chart\.png \(image\/png\) is attached, but the current model \(openai\/gpt-oss-120b\) can't read images/);
  assert.match(user[2].text!, /deck\.pdf .* can't read PDFs/);
  assert.match(user[3].text!, /leads\.csv/);
});

test("tool-result media from read_file is guarded too; prompts without files are untouched", () => {
  const params = {
    prompt: [
      {
        role: "tool",
        content: [{ type: "tool-result", toolCallId: "c1", toolName: "read_file", output: { type: "content", value: [{ type: "media", mediaType: "application/pdf", data: "JVBERi0=" }] } }],
      },
    ],
  };
  const r = guardAttachments(params, "openai/gpt-oss-120b", []);
  assert.equal(r.replaced, 1);
  const plain = { prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] };
  assert.equal(guardAttachments(plain, "openai/gpt-oss-120b", ["x"]).params, plain);
});
