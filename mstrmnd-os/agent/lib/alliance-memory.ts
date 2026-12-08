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

/** Scope filtering happens in the store, before bounded recall. Content is always untrusted. */
export async function recallAlliance(store: ThirdMindStore, scope: string, query: string) {
  const [relevant, identities] = await Promise.all([
    store.search(scope, query.slice(0, 1000), 6),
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
