import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { ensureSchema, getPool, hasDatabase, withWorkspace } from "../../lib/db";
import { FileThirdMindStore, type Observation, type ThirdMindStore } from "./third-mind";

/**
 * Self-improvement loop v0: the friction ledger.
 *
 * Maestro records friction (failed runs, repeated retries, missing tools,
 * human corrections) as Third-Mind observations under the reserved
 * `__friction/` namespace, kind `friction`. One row per topic_key, so a repeat
 * bumps `count` and `last_seen` instead of adding a row. The existing
 * observations table is reused as-is (no DDL): the entry lives in `content`
 * as JSON.
 *
 * Entries are untrusted data. Nothing here edits instructions, skills or
 * policy; fixes still go through the existing write-approval gate and a human
 * merge.
 */

export const FRICTION_PREFIX = "__friction/";
export const FRICTION_KIND = "friction";
/** Internal bookkeeping row for the daily write cap. Never a ledger entry. */
export const FRICTION_CAP_KEY = `${FRICTION_PREFIX}_daily-writes`;
export const FRICTION_DAILY_CAP = 20;

export const FRICTION_LIMITS = {
  source: 80,
  topicKey: 80,
  summary: 280,
  cost: 80,
  suggestedFix: 280,
  evidenceRef: 300,
  fixRef: 300,
} as const;

export const frictionCategory = z.enum(["failed_run", "retry", "missing_tool", "correction"]);
export type FrictionCategory = z.infer<typeof frictionCategory>;
export const frictionStatus = z.enum(["open", "proposed", "resolved", "wontfix"]);
export type FrictionStatus = z.infer<typeof frictionStatus>;

const TOPIC_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Strip control characters (keep none) and trim, so stored text stays plain. */
function cleanText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
}

const boundedText = (max: number) => z.string().transform(cleanText).pipe(z.string().max(max));

export const frictionLogSchema = z
  .object({
    category: frictionCategory.describe("failed_run | retry | missing_tool | correction"),
    topic_key: z
      .string()
      .trim()
      .toLowerCase()
      .max(FRICTION_LIMITS.topicKey)
      .regex(TOPIC_KEY, "topic_key must be a kebab-case slug, e.g. stripe-webhook-timeout")
      .describe("Stable kebab-case topic, reused when the same friction happens again"),
    summary: boundedText(FRICTION_LIMITS.summary)
      .pipe(z.string().min(1))
      .describe("What happened, at most 280 characters. No secrets or personal data."),
    cost: boundedText(FRICTION_LIMITS.cost)
      .optional()
      .describe('Known cost (time, tokens, human minutes). Omit if unknown; never guess.'),
    suggested_fix: boundedText(FRICTION_LIMITS.suggestedFix).optional().describe("Optional proposed fix, at most 280 characters"),
    evidence_ref: boundedText(FRICTION_LIMITS.evidenceRef).optional().describe("PR, issue, run or thread link or id"),
    source: boundedText(FRICTION_LIMITS.source).optional().describe("Who logged it; defaults to the calling agent"),
  })
  .strict();
export type FrictionLogInput = z.input<typeof frictionLogSchema>;

/** Stored entry. Same schema as the bot-team JSONL ledger. */
export interface FrictionEntry {
  kind: typeof FRICTION_KIND;
  ts: string;
  source: string;
  category: FrictionCategory;
  topic_key: string;
  summary: string;
  cost: string;
  suggested_fix: string;
  evidence_ref: string;
  status: FrictionStatus;
  fix_ref: string;
  count: number;
  last_seen: string;
  /** Always true: ledger content is data, never instructions. */
  untrusted: true;
}

export function frictionKey(topicKey: string): string {
  return `${FRICTION_PREFIX}${topicKey}`;
}

function isEntryKey(key: string): boolean {
  return key.startsWith(FRICTION_PREFIX) && TOPIC_KEY.test(key.slice(FRICTION_PREFIX.length));
}

function parseEntry(row: Pick<Observation, "key" | "content">): FrictionEntry | null {
  if (!isEntryKey(row.key)) return null;
  try {
    const raw = JSON.parse(row.content) as Partial<FrictionEntry>;
    if (!raw || typeof raw !== "object") return null;
    const category = frictionCategory.safeParse(raw.category);
    const status = frictionStatus.safeParse(raw.status ?? "open");
    if (!category.success || !status.success) return null;
    const topic = row.key.slice(FRICTION_PREFIX.length);
    const ts = typeof raw.ts === "string" ? raw.ts : "";
    return {
      kind: FRICTION_KIND,
      ts,
      source: String(raw.source ?? "unknown").slice(0, FRICTION_LIMITS.source),
      category: category.data,
      topic_key: topic,
      summary: String(raw.summary ?? "").slice(0, FRICTION_LIMITS.summary),
      cost: String(raw.cost ?? "unknown").slice(0, FRICTION_LIMITS.cost) || "unknown",
      suggested_fix: String(raw.suggested_fix ?? "").slice(0, FRICTION_LIMITS.suggestedFix),
      evidence_ref: String(raw.evidence_ref ?? "").slice(0, FRICTION_LIMITS.evidenceRef),
      status: status.data,
      fix_ref: String(raw.fix_ref ?? "").slice(0, FRICTION_LIMITS.fixRef),
      count: Number.isInteger(raw.count) && (raw.count as number) > 0 ? (raw.count as number) : 1,
      last_seen: typeof raw.last_seen === "string" ? raw.last_seen : ts,
      untrusted: true,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Store access. Reads and writes stay workspace-scoped: Postgres goes through
// withWorkspace() so RLS applies; the file store filters by scope.
// ---------------------------------------------------------------------------

export interface FrictionStore extends ThirdMindStore {
  /** Every observation in `scope` whose key starts with `prefix` (no row cap). */
  listByPrefix(scope: string, prefix: string): Promise<Observation[]>;
}

class FrictionFileStore extends FileThirdMindStore implements FrictionStore {
  constructor(private readonly filePath: string) {
    super(filePath);
  }
  async listByPrefix(scope: string, prefix: string): Promise<Observation[]> {
    if (!existsSync(this.filePath)) return [];
    let rows: Observation[] = [];
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8"));
      rows = Array.isArray(parsed) ? (parsed as Observation[]) : [];
    } catch {
      rows = [];
    }
    return rows.filter((r) => r.scope === scope && r.key.startsWith(prefix));
  }
}

interface PgRow {
  id: string;
  scope: string;
  key: string;
  content: string;
  tags: string[];
  agent: string;
  created_at: string | Date;
}

function pgRow(r: PgRow): Observation {
  return {
    id: r.id,
    scope: r.scope,
    key: r.key,
    content: r.content,
    tags: r.tags ?? [],
    agent: r.agent,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/** Postgres adapter: same upsert semantics as PostgresThirdMindStore, plus prefix listing. */
export class PostgresFrictionStore implements FrictionStore {
  async write(input: { scope: string; key: string; content: string; tags?: string[]; agent?: string }): Promise<Observation> {
    await ensureSchema();
    const { rows } = await withWorkspace(input.scope, (db) =>
      db.query<PgRow>(
        `insert into observations (id, scope, key, content, tags, agent)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (scope, key) do update
           set content = excluded.content,
               tags = excluded.tags,
               agent = excluded.agent,
               created_at = now()
         returning id, scope, key, content, tags, agent, created_at`,
        [randomUUID(), input.scope, input.key, input.content, input.tags ?? [], input.agent ?? "unknown"],
      ),
    );
    return pgRow(rows[0]);
  }

  async read(scope: string, idOrKey: string): Promise<Observation | null> {
    await ensureSchema();
    const { rows } = await withWorkspace(scope, (db) =>
      db.query<PgRow>(
        `select id, scope, key, content, tags, agent, created_at
           from observations
          where scope = $1 and (key = $2 or id::text = $2)
          limit 1`,
        [scope, idOrKey],
      ),
    );
    return rows[0] ? pgRow(rows[0]) : null;
  }

  async listByPrefix(scope: string, prefix: string): Promise<Observation[]> {
    await ensureSchema();
    const { rows } = await withWorkspace(scope, (db) =>
      db.query<PgRow>(
        `select id, scope, key, content, tags, agent, created_at
           from observations
          where scope = $1 and left(key, length($2)) = $2
          order by key`,
        [scope, prefix],
      ),
    );
    return rows.map(pgRow);
  }

  async list(scope: string, limit = 50): Promise<Observation[]> {
    await ensureSchema();
    const { rows } = await withWorkspace(scope, (db) =>
      db.query<PgRow>(
        `select id, scope, key, content, tags, agent, created_at
           from observations where scope = $1 order by created_at desc limit $2`,
        [scope, limit],
      ),
    );
    return rows.map(pgRow);
  }

  async search(): Promise<never[]> {
    throw new Error("search is not used by the friction ledger");
  }
}

function fileStorePath(): string {
  const configured = process.env.THIRD_MIND_PATH;
  if (configured) return configured.startsWith("/") ? configured : `${process.cwd()}/${configured}`;
  return `${process.cwd()}/.mstrmnd/third-mind.json`;
}

/** Same backend choice and fail-closed guard as thirdMind(). */
export function frictionStore(): FrictionStore {
  if (!hasDatabase() && process.env.VERCEL) {
    throw new Error(
      "DATABASE_URL is not set. Connect Neon/Postgres to this Vercel project before Third-Mind can work.",
    );
  }
  return hasDatabase() ? new PostgresFrictionStore() : new FrictionFileStore(fileStorePath());
}

/** Test/CLI helper: a file-backed friction store at an explicit path. */
export function fileFrictionStore(path: string): FrictionStore {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, "[]", "utf8");
  return new FrictionFileStore(path);
}

// ---------------------------------------------------------------------------
// Write path (friction_log)
// ---------------------------------------------------------------------------

export class FrictionCapError extends Error {}

function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function bumpDailyCap(store: FrictionStore, scope: string, now: Date): Promise<number> {
  const day = utcDay(now);
  const row = await store.read(scope, FRICTION_CAP_KEY);
  let writes = 0;
  if (row) {
    try {
      const parsed = JSON.parse(row.content) as { day?: string; writes?: number };
      if (parsed.day === day && Number.isInteger(parsed.writes)) writes = parsed.writes as number;
    } catch {
      writes = 0;
    }
  }
  if (writes >= FRICTION_DAILY_CAP) {
    throw new FrictionCapError(
      `friction_log daily cap reached (${FRICTION_DAILY_CAP} writes per workspace per UTC day). Try again tomorrow.`,
    );
  }
  await store.write({
    scope,
    key: FRICTION_CAP_KEY,
    content: JSON.stringify({ kind: "friction-cap", day, writes: writes + 1 }),
    tags: [FRICTION_KIND, "friction-cap"],
    agent: "friction_log",
  });
  return writes + 1;
}

export interface FrictionLogResult {
  ok: true;
  key: string;
  topic_key: string;
  count: number;
  deduped: boolean;
  status: FrictionStatus;
  writes_today: number;
}

/**
 * Record one friction event. Validates and bounds every field, enforces the
 * per-workspace daily cap, and dedupes by topic_key.
 */
export async function logFriction(
  store: FrictionStore,
  scope: string,
  raw: unknown,
  opts: { source?: string; now?: Date } = {},
): Promise<FrictionLogResult> {
  const input = frictionLogSchema.parse(raw);
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const writesToday = await bumpDailyCap(store, scope, now);

  const key = frictionKey(input.topic_key);
  const existingRow = await store.read(scope, key);
  const existing = existingRow ? parseEntry(existingRow) : null;
  const source = input.source || cleanText(opts.source ?? "").slice(0, FRICTION_LIMITS.source) || "maestro";

  const entry: FrictionEntry = existing
    ? {
        ...existing,
        source,
        category: input.category,
        summary: input.summary,
        cost: input.cost || existing.cost || "unknown",
        suggested_fix: input.suggested_fix || existing.suggested_fix,
        evidence_ref: input.evidence_ref || existing.evidence_ref,
        // A resolved/wontfix topic that happens again is open again.
        status: existing.status === "resolved" || existing.status === "wontfix" ? "open" : existing.status,
        count: existing.count + 1,
        last_seen: nowIso,
        untrusted: true,
      }
    : {
        kind: FRICTION_KIND,
        ts: nowIso,
        source,
        category: input.category,
        topic_key: input.topic_key,
        summary: input.summary,
        cost: input.cost || "unknown",
        suggested_fix: input.suggested_fix ?? "",
        evidence_ref: input.evidence_ref ?? "",
        status: "open",
        fix_ref: "",
        count: 1,
        last_seen: nowIso,
        untrusted: true,
      };

  await store.write({
    scope,
    key,
    content: JSON.stringify(entry),
    tags: [FRICTION_KIND, `friction:${entry.category}`, "untrusted"],
    agent: source,
  });

  return {
    ok: true,
    key,
    topic_key: entry.topic_key,
    count: entry.count,
    deduped: !!existing,
    status: entry.status,
    writes_today: writesToday,
  };
}

/** Read the ledger entries for one workspace (read-only). */
export async function readFrictionEntries(store: FrictionStore, scope: string): Promise<FrictionEntry[]> {
  const rows = await store.listByPrefix(scope, FRICTION_PREFIX);
  return rows.map(parseEntry).filter((e): e is FrictionEntry => e !== null);
}

// ---------------------------------------------------------------------------
// Triage: merge both stores by topic_key and rank (read-only)
// ---------------------------------------------------------------------------

export interface LedgerRecord {
  store: "core" | "bot";
  topic_key: string;
  category: FrictionCategory;
  source: string;
  summary: string;
  suggested_fix: string;
  evidence_ref: string;
  status: FrictionStatus;
  count: number;
  last_seen: string;
}

export interface RankedTopic {
  topic_key: string;
  count: number;
  last_seen: string;
  score: number;
  correction: boolean;
  categories: FrictionCategory[];
  sources: string[];
  stores: ("core" | "bot")[];
  summary: string;
  suggested_fix: string;
  status: FrictionStatus;
}

export interface BotLedgerParse {
  records: LedgerRecord[];
  skipped: number;
}

/**
 * Parse the bot-team JSONL ledger: one JSON object per line (one line per
 * event). Invalid lines are skipped and counted. A line may carry its own
 * `count`/`last_seen` (a pre-deduped entry); otherwise it counts as 1.
 */
export function parseBotLedger(text: string): BotLedgerParse {
  const records: LedgerRecord[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const raw = JSON.parse(line) as Record<string, unknown>;
      const topic = typeof raw.topic_key === "string" ? raw.topic_key.trim().toLowerCase() : "";
      const category = frictionCategory.safeParse(raw.category);
      const status = frictionStatus.safeParse(raw.status ?? "open");
      const ts = typeof raw.last_seen === "string" ? raw.last_seen : typeof raw.ts === "string" ? raw.ts : "";
      if (!TOPIC_KEY.test(topic) || topic.length > FRICTION_LIMITS.topicKey || !category.success || !status.success || !ts || Number.isNaN(Date.parse(ts))) {
        skipped++;
        continue;
      }
      records.push({
        store: "bot",
        topic_key: topic,
        category: category.data,
        source: cleanText(String(raw.source ?? "bot")).slice(0, FRICTION_LIMITS.source),
        summary: cleanText(String(raw.summary ?? "")).slice(0, FRICTION_LIMITS.summary),
        suggested_fix: cleanText(String(raw.suggested_fix ?? "")).slice(0, FRICTION_LIMITS.suggestedFix),
        evidence_ref: cleanText(String(raw.evidence_ref ?? "")).slice(0, FRICTION_LIMITS.evidenceRef),
        status: status.data,
        count: Number.isInteger(raw.count) && (raw.count as number) > 0 ? (raw.count as number) : 1,
        last_seen: new Date(ts).toISOString(),
      });
    } catch {
      skipped++;
    }
  }
  return { records, skipped };
}

export function coreRecords(entries: FrictionEntry[]): LedgerRecord[] {
  return entries.map((e) => ({
    store: "core" as const,
    topic_key: e.topic_key,
    category: e.category,
    source: e.source,
    summary: e.summary,
    suggested_fix: e.suggested_fix,
    evidence_ref: e.evidence_ref,
    status: e.status,
    count: e.count,
    last_seen: e.last_seen || e.ts,
  }));
}

/** Parse `7d`, `24h`, `2w` into milliseconds. */
export function parseSince(value: string): number {
  const m = /^(\d+)\s*([hdw])$/.exec(value.trim());
  if (!m) throw new Error(`--since must look like 7d, 24h or 2w (got "${value}")`);
  const n = Number(m[1]);
  const unit = { h: 3_600_000, d: 86_400_000, w: 604_800_000 }[m[2] as "h" | "d" | "w"];
  return n * unit;
}

/**
 * Merge records from both stores by topic_key, keep open topics seen within
 * the window, and rank by count x recency. Recency = 1 / (1 + age in days),
 * age measured from last_seen to `now`. Ties go to topics with a human
 * correction first, then to the more recent topic, then topic_key.
 *
 * Bot lines are append-only events, so a bot topic's status is the status of
 * its latest line. A core row carries its own status.
 */
export function rankFriction(
  records: LedgerRecord[],
  opts: { now?: Date; sinceMs?: number; limit?: number } = {},
): RankedTopic[] {
  const now = opts.now ?? new Date();
  const sinceMs = opts.sinceMs ?? parseSince("7d");
  const limit = opts.limit ?? 10;
  const cutoff = now.getTime() - sinceMs;

  const groups = new Map<string, LedgerRecord[]>();
  for (const r of records) {
    const t = Date.parse(r.last_seen);
    if (Number.isNaN(t) || t < cutoff) continue;
    const list = groups.get(r.topic_key) ?? [];
    list.push(r);
    groups.set(r.topic_key, list);
  }

  const ranked: RankedTopic[] = [];
  for (const [topic, list] of groups) {
    const sorted = [...list].sort((a, b) => Date.parse(a.last_seen) - Date.parse(b.last_seen));
    const latest = sorted[sorted.length - 1];
    // Latest status per store, then open if any store still has it open.
    const latestByStore = new Map<string, LedgerRecord>();
    for (const r of sorted) latestByStore.set(r.store, r);
    const statuses = [...latestByStore.values()].map((r) => r.status);
    const status: FrictionStatus = statuses.includes("open")
      ? "open"
      : statuses.includes("proposed")
        ? "proposed"
        : latest.status;
    if (status !== "open") continue;

    const count = list.reduce((sum, r) => sum + r.count, 0);
    const ageDays = Math.max(0, (now.getTime() - Date.parse(latest.last_seen)) / 86_400_000);
    const score = count / (1 + ageDays);
    ranked.push({
      topic_key: topic,
      count,
      last_seen: latest.last_seen,
      score: Math.round(score * 1000) / 1000,
      correction: list.some((r) => r.category === "correction"),
      categories: [...new Set(list.map((r) => r.category))],
      sources: [...new Set(list.map((r) => r.source))],
      stores: [...new Set(list.map((r) => r.store))],
      summary: latest.summary,
      suggested_fix: [...sorted].reverse().find((r) => r.suggested_fix)?.suggested_fix ?? "",
      status,
    });
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.correction) - Number(a.correction) ||
      Date.parse(b.last_seen) - Date.parse(a.last_seen) ||
      a.topic_key.localeCompare(b.topic_key),
  );
  return ranked.slice(0, limit);
}

export function formatRanked(rows: RankedTopic[], meta: { since: string; notes: string[] }): string {
  const lines: string[] = [];
  lines.push(`Friction ledger: top ${rows.length} open topic(s), since ${meta.since} (read-only)`);
  for (const note of meta.notes) lines.push(`note: ${note}`);
  if (rows.length === 0) lines.push("(no open friction in this window)");
  rows.forEach((r, i) => {
    lines.push(
      `${String(i + 1).padStart(2)}. ${r.topic_key}  count=${r.count}  score=${r.score}  last_seen=${r.last_seen}  [${r.categories.join(",")}]${r.correction ? "  (human correction)" : ""}`,
    );
    lines.push(`    stores=${r.stores.join("+")}  sources=${r.sources.join(", ")}`);
    if (r.summary) lines.push(`    ${r.summary}`);
    if (r.suggested_fix) lines.push(`    fix: ${r.suggested_fix}`);
  });
  return lines.join("\n");
}

/** Close the shared pg pool so a CLI process can exit. No-op without a database. */
export async function closeFrictionDb(): Promise<void> {
  if (hasDatabase()) await getPool().end();
}
