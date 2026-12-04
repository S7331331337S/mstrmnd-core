import { z } from "zod";

/** Shapes and helpers for the Brief-to-Proposal Extractor. Safe to import on the client. */

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_CHARS = 20_000;
export const MIN_TEXT_CHARS = 20;
export const ACCEPTED_MIME = ["application/pdf", "image/png", "image/jpeg", "text/plain"] as const;

const item = z.string().trim().min(1).max(280);
const list = z.array(item).max(12);

export const BudgetSchema = z
  .object({
    min: z.number().nonnegative(),
    max: z.number().nonnegative(),
    currency: z.string().max(8).nullable(),
  })
  .nullable();

export const DeadlineSchema = z.object({
  label: z.string().trim().min(1).max(80),
  /** Display date, e.g. "Mar 14, 2027". Null if no date could be parsed. */
  date: z.string().min(1).max(40).nullable(),
  /** UTC calendar day YYYY-MM-DD, for sorting. */
  iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type Deadline = z.infer<typeof DeadlineSchema>;

export const ProposalSchema = z.object({
  client: z.string().trim().min(1).max(160).nullable(),
  goals: list,
  budget: BudgetSchema,
  budget_raw: z.string().max(160).nullable(),
  deadlines: z.array(DeadlineSchema).max(12),
  stack_hints: list,
  stakeholders: list,
  risks: list,
  open_questions: list,
});
export type Proposal = z.infer<typeof ProposalSchema>;

export type FieldKey = Exclude<keyof Proposal, "budget_raw">;
export const FIELD_ORDER: FieldKey[] = [
  "client",
  "goals",
  "budget",
  "deadlines",
  "stack_hints",
  "stakeholders",
  "risks",
  "open_questions",
];
export const FIELD_LABEL: Record<FieldKey, string> = {
  client: "Client",
  goals: "Goals",
  budget: "Budget",
  deadlines: "Deadlines",
  stack_hints: "Stack hints",
  stakeholders: "Stakeholders",
  risks: "Risks",
  open_questions: "Open questions",
};

export type ExtractResponse = {
  proposal: Proposal;
  /** Per-field confidence from the model, 0 to 1, when it reports one. */
  confidence: Partial<Record<FieldKey, number>>;
  usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  model: string;
  demo: { remainingToday: number; dailyLimit: number };
};

const CURRENCY: Array<[RegExp, string]> = [
  [/\$|usd|dollar/i, "USD"],
  [/€|eur/i, "EUR"],
  [/£|gbp/i, "GBP"],
];

/** "Between $60k and $85k" -> { min: 60000, max: 85000, currency: "USD" }. Null if no number is found. */
export function parseBudget(raw: string | null | undefined): z.infer<typeof BudgetSchema> {
  if (!raw) return null;
  const nums: number[] = [];
  for (const m of raw.matchAll(/(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s*(k|m|thousand|million)?\b/gi)) {
    let n = Number(m[1].replace(/[,\s]/g, ""));
    const unit = (m[2] ?? "").toLowerCase();
    if (unit === "k" || unit === "thousand") n *= 1_000;
    if (unit === "m" || unit === "million") n *= 1_000_000;
    if (Number.isFinite(n)) nums.push(n);
  }
  if (nums.length === 0) return null;
  const currency = CURRENCY.find(([re]) => re.test(raw))?.[1] ?? null;
  return { min: Math.min(...nums), max: Math.max(...nums), currency };
}

export function formatBudget(b: NonNullable<Proposal["budget"]>): string {
  const f = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
  const cur = b.currency ? `${b.currency} ` : "";
  return b.min === b.max ? `${cur}${f(b.min)}` : `${cur}${f(b.min)} to ${f(b.max)}`;
}

export function isEmptyProposal(p: Proposal): boolean {
  return (
    !p.client &&
    !p.budget &&
    !p.budget_raw &&
    [p.goals, p.deadlines, p.stack_hints, p.stakeholders, p.risks, p.open_questions].every((l) => l.length === 0)
  );
}

/** Markdown export: every non-empty field, in card order. */
export function toMarkdown(p: Proposal): string {
  const out: string[] = ["# Proposal skeleton", ""];
  if (p.client) out.push(`**Client:** ${p.client}`, "");
  if (p.budget || p.budget_raw) {
    out.push(`**Budget:** ${p.budget ? formatBudget(p.budget) : p.budget_raw}`, "");
  }
  const lists: Array<[string, string[]]> = [
    ["Goals", p.goals],
    ["Deadlines", p.deadlines.map(formatDeadline)],
    ["Stack hints", p.stack_hints],
    ["Stakeholders", p.stakeholders],
    ["Risks", p.risks],
    ["Open questions", p.open_questions],
  ];
  for (const [title, items] of lists) {
    if (items.length === 0) continue;
    out.push(`## ${title}`, ...items.map((i) => `- ${i}`), "");
  }
  return out.join("\n").trimEnd() + "\n";
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

const utcDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const formatShortDate = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);

/** Sentence case for list items. Title-case phrases become sentence case; acronyms, dotted names (Next.js) and mixed-case names are left alone. */
export function toSentenceCase(s: string): string {
  const parts = s.split(/(\s+)/);
  const words = parts.filter((p) => /[A-Za-z]/.test(p));
  const keepAsIs = (p: string) => /^[A-Z0-9]{2,}$/.test(p) || /\.[A-Za-z]/.test(p);
  const isTitleWord = (p: string) => keepAsIs(p) || /^[A-Z][a-z'’]*$/.test(p);
  const titlePhrase = words.length >= 2 && words.every(isTitleWord);
  if (!titlePhrase) {
    if (/^[a-z]/.test(s)) return s.charAt(0).toUpperCase() + s.slice(1);
    return s;
  }
  let started = false;
  return parts
    .map((p) => {
      if (!/[A-Za-z]/.test(p)) return p;
      if (keepAsIs(p)) {
        started = true;
        return p;
      }
      if (!started) {
        started = true;
        return p.charAt(0).toUpperCase() + p.slice(1);
      }
      return p.toLowerCase();
    })
    .join("");
}

export function formatDeadline(d: Deadline): string {
  return d.date ? `${d.label}: ${d.date}` : d.label;
}

type ParsedDay = { month: number; day: number; year: number | null; index: number; length: number };

function matchDate(raw: string): ParsedDay | null {
  const s = raw;
  const patterns: Array<[RegExp, (m: RegExpExecArray) => ParsedDay | null]> = [
    [
      /\b(20\d{2}|19\d{2})-(\d{1,2})-(\d{1,2})\b/,
      (m) => ({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]), index: m.index, length: m[0].length }),
    ],
    [
      /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}|19\d{2}))?\b/,
      (m) => {
        const month = MONTHS[m[1].toLowerCase()];
        if (!month) return null;
        return { month, day: Number(m[2]), year: m[3] ? Number(m[3]) : null, index: m.index, length: m[0].length };
      },
    ],
    [
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?(?:,?\s*(20\d{2}|19\d{2}))?\b/,
      (m) => {
        const month = MONTHS[m[2].toLowerCase()];
        if (!month) return null;
        return { month, day: Number(m[1]), year: m[3] ? Number(m[3]) : null, index: m.index, length: m[0].length };
      },
    ],
  ];
  for (const [re, take] of patterns) {
    const m = re.exec(s);
    if (!m) continue;
    const parsed = take(m);
    if (!parsed) continue;
    if (parsed.month < 1 || parsed.month > 12 || parsed.day < 1 || parsed.day > 31) continue;
    return parsed;
  }
  return null;
}

/** Resolve a month/day (and optional year) against a reference day. Explicit years are kept. Otherwise the next occurrence on or after the day after `reference` is used. */
export function inferDeadlineDate(month: number, day: number, year: number | null, reference: Date): Date {
  if (year != null) return utcDay(year, month, day);
  const ref = utcDay(reference.getUTCFullYear(), reference.getUTCMonth() + 1, reference.getUTCDate());
  let d = utcDay(ref.getUTCFullYear(), month, day);
  if (d.getTime() < ref.getTime()) d = utcDay(ref.getUTCFullYear() + 1, month, day);
  return d;
}

function labelFromRemainder(raw: string, hit: ParsedDay | null): string {
  let rest = hit ? `${raw.slice(0, hit.index)} ${raw.slice(hit.index + hit.length)}` : raw;
  rest = rest
    .replace(/\b(by|on|due|before|after|deadline|date|the)\b/gi, " ")
    .replace(/[:\-–,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!rest) return "Deadline";
  if (/^(go[-\s]?live|live|launch)$/i.test(rest)) return "Launch";
  if (/sign[-\s]?off/i.test(rest)) return rest.replace(/sign[-\s]?off/i, "sign-off");
  return toSentenceCase(rest).slice(0, 80);
}

export function parseBriefDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const hit = matchDate(raw);
  if (!hit) return null;
  const year = hit.year ?? new Date().getUTCFullYear();
  const d = utcDay(year, hit.month, hit.day);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Parse extracted deadline strings into labelled, year-resolved, chronologically sorted entries. */
export function parseDeadlines(items: string[], reference: Date = new Date()): Deadline[] {
  const out: Deadline[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const hit = matchDate(raw);
    const label = labelFromRemainder(raw, hit);
    let date: string | null = null;
    let iso: string | null = null;
    if (hit) {
      const d = inferDeadlineDate(hit.month, hit.day, hit.year, reference);
      if (!Number.isNaN(d.getTime())) {
        date = formatShortDate(d);
        iso = isoDay(d);
      }
    }
    const key = `${label.toLowerCase()}|${iso ?? raw.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, date, iso });
  }
  out.sort((a, b) => {
    if (a.iso && b.iso) return a.iso.localeCompare(b.iso);
    if (a.iso) return -1;
    if (b.iso) return 1;
    return 0;
  });
  return out.slice(0, 12);
}
