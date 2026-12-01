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

export const ProposalSchema = z.object({
  client: z.string().trim().min(1).max(160).nullable(),
  goals: list,
  budget: BudgetSchema,
  budget_raw: z.string().max(160).nullable(),
  deadlines: list,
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
    ["Deadlines", p.deadlines],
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
