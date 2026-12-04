"use client";

import {
  FIELD_LABEL,
  formatBudget,
  formatDeadline,
  type ExtractResponse,
  type FieldKey,
  type Proposal,
} from "@/lib/labs/brief-schema";

type Props = {
  proposal: Proposal;
  confidence: ExtractResponse["confidence"];
  onCopyJson: () => void;
  onExportMarkdown: () => void;
  status: string;
};

const LIST_FIELDS: FieldKey[] = ["goals", "deadlines", "stack_hints", "stakeholders", "risks", "open_questions"];
const LOW_CONFIDENCE = 0.5;

function Section({ id, label, low, index, children }: { id: string; label: string; low: boolean; index: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`bx-h-${id}`} className="bx-reveal" style={{ ["--bx-i" as string]: index }}>
      <h3 id={`bx-h-${id}`} className="label-legible flex items-center gap-2">
        {label}
        {low && (
          <span className="bx-check" title="The model was unsure about this one. Worth a second look.">
            Check
          </span>
        )}
      </h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** One-page proposal skeleton. Monochrome mercury edge; a spectrum fringe exists but ships at zero. */
export function ProposalCard({ proposal, confidence, onCopyJson, onExportMarkdown, status }: Props) {
  const low = (k: FieldKey) => typeof confidence[k] === "number" && (confidence[k] as number) < LOW_CONFIDENCE;
  let i = 0;
  return (
    <article className="bx-card" aria-label="Proposal skeleton">
      <span className="bx-edge" aria-hidden />
      <span className="bx-fringe" aria-hidden />
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-strong px-6 py-5 sm:px-8">
        <div className="min-w-0">
          <p className="label-legible">Proposal skeleton</p>
          <h2 className="mt-2 text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
            {proposal.client ?? "Client not named"}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="bx-btn" onClick={onCopyJson}>
            Copy JSON
          </button>
          <button type="button" className="bx-btn bx-btn-primary" onClick={onExportMarkdown}>
            Export Markdown
          </button>
        </div>
      </header>
      <div className="grid gap-x-10 gap-y-7 px-6 py-6 sm:grid-cols-2 sm:px-8 sm:py-8">
        {(proposal.budget || proposal.budget_raw) && (
          <Section id="budget" label={FIELD_LABEL.budget} low={low("budget")} index={i++}>
            <p className="tabular text-xl text-foreground">
              {proposal.budget ? formatBudget(proposal.budget) : proposal.budget_raw}
            </p>
            {proposal.budget && proposal.budget_raw && (
              <p className="mt-1 text-sm text-muted-strong">As written: {proposal.budget_raw}</p>
            )}
          </Section>
        )}
        {LIST_FIELDS.map((k) => {
          const items =
            k === "deadlines" ? proposal.deadlines.map(formatDeadline) : proposal[k as "goals"];
          if (items.length === 0) return null;
          return (
            <Section key={k} id={k} label={FIELD_LABEL[k]} low={low(k)} index={i++}>
              <ul className="flex flex-col gap-1.5 text-[15px] leading-snug text-foreground">
                {items.map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span aria-hidden className="bx-bullet" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Section>
          );
        })}
      </div>
      <p role="status" aria-live="polite" className="min-h-6 border-t border-line px-6 py-3 text-xs text-muted-strong sm:px-8">
        {status}
      </p>
    </article>
  );
}

export function ProposalSkeleton() {
  return (
    <div className="bx-card" aria-hidden>
      <span className="bx-edge" />
      <div className="border-b border-line-strong px-6 py-5 sm:px-8">
        <div className="bx-shimmer h-3 w-28" />
        <div className="bx-shimmer mt-4 h-8 w-2/5" />
      </div>
      <div className="grid gap-x-10 gap-y-7 px-6 py-6 sm:grid-cols-2 sm:px-8 sm:py-8">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <div key={n}>
            <div className="bx-shimmer h-3 w-24" />
            <div className="bx-shimmer mt-3 h-4 w-full" />
            <div className="bx-shimmer mt-2 h-4 w-4/5" />
          </div>
        ))}
      </div>
    </div>
  );
}
