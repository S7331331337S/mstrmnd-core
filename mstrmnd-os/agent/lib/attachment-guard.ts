/**
 * Attachment guard: AI SDK middleware that keeps image/PDF parts away from
 * models that can't read them.
 *
 * - If the model serving the call can't read a file part (e.g. a text-only
 *   model such as openai/gpt-oss-120b), the part is replaced with a short text
 *   note naming the file, so the request still succeeds and the model can tell
 *   the person what it couldn't see (and use `read_file` on text files).
 * - When the prompt carries images or PDFs, AI Gateway fallbacks that can't
 *   read them are removed for that call, so a fallback never turns a working
 *   multimodal turn into a provider error.
 */
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import { canRead, modelCaps, needFor, type ModelInputCaps } from "../../lib/model-capabilities";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

function readable(caps: ModelInputCaps, mediaType: string): boolean {
  if (mediaType.startsWith("image/")) return caps.images;
  if (mediaType === "application/pdf") return caps.pdfs;
  return true; // text-like parts are fine everywhere
}

function note(filename: unknown, mediaType: string, modelId: string): Rec {
  const name = typeof filename === "string" && filename ? filename : "an attachment";
  return {
    type: "text",
    text: `[${name} (${mediaType}) is attached, but the current model (${modelId}) can't read ${
      mediaType === "application/pdf" ? "PDFs" : "images"
    }. Tell the person you couldn't view it and offer to work from a text description or a text/CSV version.]`,
  };
}

export interface GuardResult {
  params: Rec;
  replaced: number;
  mediaTypes: string[];
}

/** Pure transform, exported for tests. */
export function guardAttachments(params: Rec, modelId: string, fallbacks: readonly string[]): GuardResult {
  const caps = modelCaps(modelId);
  const prompt = Array.isArray(params.prompt) ? params.prompt : null;
  if (!prompt) return { params, replaced: 0, mediaTypes: [] };

  let replaced = 0;
  const kept: string[] = [];
  const fix = (part: unknown): unknown => {
    if (!isRec(part)) return part;
    const mediaType = typeof part.mediaType === "string" ? part.mediaType : undefined;
    const isFile = part.type === "file" || part.type === "image" || part.type === "media" || part.type === "file-data" || part.type === "image-data";
    if (!isFile || !mediaType) return part;
    if (!(mediaType.startsWith("image/") || mediaType === "application/pdf")) return part;
    if (readable(caps, mediaType)) {
      kept.push(mediaType);
      return part;
    }
    replaced++;
    return note(part.filename, mediaType, modelId);
  };

  const nextPrompt = prompt.map((msg) => {
    if (!isRec(msg) || !Array.isArray(msg.content)) return msg;
    const content = msg.content.map((part) => {
      if (isRec(part) && part.type === "tool-result" && isRec(part.output) && part.output.type === "content" && Array.isArray(part.output.value)) {
        return { ...part, output: { ...part.output, value: part.output.value.map(fix) } };
      }
      return fix(part);
    });
    return { ...msg, content };
  });

  let next: Rec = replaced > 0 ? { ...params, prompt: nextPrompt } : params;

  const need = needFor(kept);
  if ((need.images || need.pdfs) && fallbacks.length > 0) {
    const capable = fallbacks.filter((f) => canRead(modelCaps(f), need));
    if (capable.length !== fallbacks.length) {
      const po = isRec(next.providerOptions) ? next.providerOptions : {};
      const gw = isRec(po.gateway) ? po.gateway : {};
      next = { ...next, providerOptions: { ...po, gateway: { ...gw, models: capable } } };
    }
  }
  return { params: next, replaced, mediaTypes: kept };
}

export function attachmentGuardMiddleware(fallbacks: () => readonly string[]): LanguageModelMiddleware {
  return {
    transformParams: async ({ params, model }) => {
      const id = (model as { modelId?: string }).modelId ?? "";
      return guardAttachments(params as unknown as Rec, id, fallbacks()).params as unknown as typeof params;
    },
  };
}

export function withAttachmentGuard(model: LanguageModel, fallbacks: () => readonly string[]): LanguageModel {
  if (typeof model === "string") return model;
  return wrapLanguageModel({
    model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: attachmentGuardMiddleware(fallbacks),
  });
}
