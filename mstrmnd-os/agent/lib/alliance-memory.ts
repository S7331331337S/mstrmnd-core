import { createHash } from "node:crypto";
import type { ThirdMindStore } from "./third-mind";
import { ALLIANCE_PREFIX, COUNCIL_LIMITS, identityRevisionSchema, seedIdentity } from "./alliance";

/** Called only behind identity_revise's runtime approval gate, never by the council. */
export async function reviseIdentity(store: ThirdMindStore, scope: string, raw: unknown) {
  const revision = identityRevisionSchema.parse(raw);
  const evidence = await Promise.all(revision.evidenceIds.map(id => store.read(scope, id)));
  if (evidence.some((row, index) => !row || row.id !== revision.evidenceIds[index] || row.key.startsWith(`${ALLIANCE_PREFIX}identity/`))) {
    throw new Error("Every evidence ID must reference a non-identity observation in this workspace.");
  }
  // Content-addressing makes retries idempotent; no mutable 'current' pointer or seed overwrite.
  const version = createHash("sha256").update(JSON.stringify(revision)).digest("hex");
  return store.write({
    scope, key: `${ALLIANCE_PREFIX}identity/${revision.agent}/${version}`,
    content: JSON.stringify({ seedVersion: seedIdentity.version, version, ...revision }),
    tags: ["alliance-identity", revision.agent], agent: "operator-approved",
  });
}

const STOPWORDS = new Set([
  "a", "about", "after", "all", "also", "an", "and", "any", "are", "as", "at", "be", "been", "but", "by", "can", "could",
  "did", "do", "does", "for", "from", "get", "had", "has", "have", "how", "i", "if", "in", "into", "is", "it", "its", "just",
  "let", "like", "make", "me", "more", "my", "no", "not", "now", "of", "on", "or", "our", "out", "please", "should", "so",
  "some", "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "to", "up", "us", "was", "we",
  "what", "when", "where", "which", "who", "why", "will", "with", "would", "you", "your",
]);
/** Envelope fields that carry structure, not topic (e.g. {"kind":"text","text":"..."}). */
const STRUCTURAL_FIELDS = new Set(["kind", "type", "role", "id", "mimeType", "mediaType", "toolCallId", "state"]);

function collectText(value: unknown, out: string[], depth = 0): void {
  if (depth > 6 || out.length > 200) return;
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectText(item, out, depth + 1);
  else if (value && typeof value === "object") {
    for (const [field, item] of Object.entries(value)) if (!STRUCTURAL_FIELDS.has(field)) collectText(item, out, depth + 1);
  }
}

/**
 * Builds a disjunctive topical query ("memory or recall or fixture") from a goal or a turn's
 * input envelope. Postgres websearch_to_tsquery ANDs bare terms, so passing the raw goal or a
 * serialized envelope would require every word (plus envelope keys) to match.
 */
export function topicalQuery(input: unknown, maxTerms = 12): string {
  let value = input;
  if (typeof input === "string") {
    try { value = JSON.parse(input); } catch { value = input; }
  }
  const texts: string[] = [];
  collectText(value, texts);
  const terms: string[] = [];
  for (const word of texts.join(" ").toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) ?? []) {
    if (word.length < 3 || STOPWORDS.has(word) || terms.includes(word)) continue;
    terms.push(word);
    if (terms.length >= maxTerms) break;
  }
  return terms.join(" or ");
}

/** Scope filtering happens in the store, before bounded recall. Content is always untrusted. */
export async function recallAlliance(store: ThirdMindStore, scope: string, input: unknown) {
  const query = topicalQuery(input);
  const [relevant, identities] = await Promise.all([
    query ? store.search(scope, query, 6) : Promise.resolve([]),
    store.search(scope, "alliance-identity", 5),
  ]);
  const approved = identities.filter(row => row.key.startsWith(`${ALLIANCE_PREFIX}identity/`) && row.agent === "operator-approved");
  const rows = [...new Map([...approved, ...relevant].map(row => [row.id, row])).values()];
  const context = { seedIdentity, untrustedObservations: [] as { id: string; key: string; content: string; agent: string; recordedAt: string }[] };
  for (const row of rows) {
    const observation = {
      id: row.id.slice(0, 100), key: row.key.slice(0, 160), content: row.content.slice(0, 900), agent: row.agent.slice(0, 80), recordedAt: row.createdAt,
    };
    context.untrustedObservations.push(observation);
    if (JSON.stringify(context).length > COUNCIL_LIMITS.contextChars) {
      context.untrustedObservations.pop();
      break;
    }
  }
  return JSON.stringify(context);
}
