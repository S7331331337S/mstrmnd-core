import { createHash } from "node:crypto";
import {
  assertEmbeddings,
  resolveModelProvider,
  type ModelProvider,
} from "./model-provider";

export type EmbeddingProvider = Pick<ModelProvider, "id" | "embed" | "embeddingModel">;

export interface Embedding {
  input: string;
  vector: number[];
  /** Embedding model that produced `vector`; vectors only compare within one model. */
  model: string;
}

export interface VectorDocument {
  id: string;
  text: string;
}

export interface VectorMatch {
  id: string;
  score: number;
}

export interface VectorEngineOptions {
  /** Inputs per provider call (default 96). */
  batchSize?: number;
  /** Characters kept per input before embedding (default 8000, ~2k tokens). */
  maxInputChars?: number;
}

interface IndexedVector {
  hash: string;
  vector: number[];
}

/**
 * Embeds text through the configured ModelProvider and ranks an in-memory
 * index by cosine similarity. Vectors are cached by content hash so a sync
 * only re-embeds documents that changed.
 */
export class VectorEngine {
  private resolved?: EmbeddingProvider;
  private readonly providerSource?: EmbeddingProvider | (() => EmbeddingProvider);
  private readonly batchSize: number;
  private readonly maxInputChars: number;
  private index = new Map<string, IndexedVector>();
  private indexModel?: string;

  /**
   * Without a provider, the one selected by MSTRMND_MODEL_PROVIDER is resolved on
   * first use, so construction never fails on missing configuration.
   */
  constructor(
    provider?: EmbeddingProvider | (() => EmbeddingProvider),
    options: VectorEngineOptions = {}
  ) {
    this.providerSource = provider;
    this.batchSize = Math.max(1, Math.floor(options.batchSize ?? 96));
    this.maxInputChars = Math.max(1, Math.floor(options.maxInputChars ?? 8000));
  }

  private provider(): EmbeddingProvider & { embed: NonNullable<ModelProvider["embed"]> } {
    this.resolved ??=
      typeof this.providerSource === "function"
        ? this.providerSource()
        : (this.providerSource ?? resolveModelProvider());
    const p = this.resolved;
    if (!p.embed) {
      throw new Error(`model provider "${p.id}" does not support embeddings`);
    }
    return p as EmbeddingProvider & { embed: NonNullable<ModelProvider["embed"]> };
  }

  get model(): string {
    const p = this.provider();
    return p.embeddingModel ?? p.id;
  }

  get size(): number {
    return this.index.size;
  }

  async embed(input: string): Promise<Embedding> {
    const [embedding] = await this.embedMany([input]);
    return embedding;
  }

  async embedMany(inputs: string[]): Promise<Embedding[]> {
    const provider = this.provider();
    const model = provider.embeddingModel ?? provider.id;
    const out: Embedding[] = [];
    for (let i = 0; i < inputs.length; i += this.batchSize) {
      const batch = inputs.slice(i, i + this.batchSize);
      const vectors = assertEmbeddings(
        await provider.embed(batch.map((s) => this.prepare(s))),
        batch.length,
        `model provider "${provider.id}"`
      );
      batch.forEach((input, j) => out.push({ input, vector: vectors[j], model }));
    }
    return out;
  }

  /**
   * Make the index match `docs` exactly: embed new or changed documents and
   * drop ids that are no longer present. Returns how many were embedded.
   */
  async sync(docs: VectorDocument[]): Promise<number> {
    this.resetIfModelChanged();
    const wanted = new Map(docs.map((d) => [d.id, d]));
    for (const id of this.index.keys()) {
      if (!wanted.has(id)) this.index.delete(id);
    }
    const stale = [...wanted.values()]
      .map((doc) => ({ doc, hash: contentHash(this.prepare(doc.text)) }))
      .filter(({ doc, hash }) => this.index.get(doc.id)?.hash !== hash);
    if (stale.length === 0) return 0;

    const embeddings = await this.embedMany(stale.map(({ doc }) => doc.text));
    stale.forEach(({ doc, hash }, i) => {
      this.index.set(doc.id, { hash, vector: embeddings[i].vector });
    });
    return stale.length;
  }

  remove(id: string): void {
    this.index.delete(id);
  }

  clear(): void {
    this.index.clear();
  }

  /** Rank indexed documents against `text`, highest cosine similarity first. */
  async query(text: string, limit = 10): Promise<VectorMatch[]> {
    this.resetIfModelChanged();
    if (this.index.size === 0 || limit <= 0) return [];
    const { vector } = await this.embed(text);
    return this.rank(vector, limit);
  }

  rank(vector: number[], limit = 10): VectorMatch[] {
    const matches: VectorMatch[] = [];
    for (const [id, entry] of this.index) {
      if (entry.vector.length !== vector.length) {
        throw new Error(
          `embedding dimension mismatch for "${id}" (${entry.vector.length} vs ${vector.length})`
        );
      }
      matches.push({ id, score: cosineSimilarity(vector, entry.vector) });
    }
    return matches.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  private prepare(text: string): string {
    // Providers reject empty strings; a single space embeds as "no content".
    const trimmed = text.slice(0, this.maxInputChars);
    return trimmed.trim() ? trimmed : " ";
  }

  private resetIfModelChanged(): void {
    const model = this.model;
    if (this.indexModel !== model) {
      this.index.clear();
      this.indexModel = model;
    }
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`vectors must have equal length (${a.length} vs ${b.length})`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
