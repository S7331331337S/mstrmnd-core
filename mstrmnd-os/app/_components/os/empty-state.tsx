"use client";

import { ROSTER } from "@/app/_components/roster";
import { Icon } from "./icons";
import { STARTERS } from "./nav";
import { focusComposer } from "./chat-sessions";

/**
 * The empty state teaches the model of the product in one screen: what to ask,
 * how the alliance works, and that consequential actions wait for you.
 */
export function EmptyState({ firstName, provider }: { firstName: string; provider: string }) {
  return (
    <div className="rise flex flex-col gap-10 py-6 sm:py-10">
      <div className="flex flex-col gap-4">
        <span className="label flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-accent pulse" /> Alliance standing by · {provider}
        </span>
        <h1 className="display-pixel max-w-[16ch] text-[34px] leading-[1.05] tracking-tight text-foreground sm:text-[44px]">
          What should the alliance do, {firstName}?
        </h1>
        <p className="max-w-[56ch] text-[15px] leading-relaxed text-muted">
          Give Maestro a goal in plain words. It pulls context from your Third-Mind, hands parts to
          specialists, and shows every step here. Anything consequential waits for your approval.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2">
        {STARTERS.map((s, i) => (
          <button
            key={s.title}
            type="button"
            onClick={() => focusComposer(s.prompt)}
            className="group flex flex-col gap-2 bg-surface p-4 text-left transition-colors hover:bg-surface-2"
          >
            <span className="flex items-center justify-between">
              <span className="mono text-[10px] text-faint">0{i + 1}</span>
              <Icon
                name="corner"
                size={14}
                className="text-faint transition-transform group-hover:-translate-x-0.5 group-hover:text-foreground"
              />
            </span>
            <span className="text-[15px] text-foreground">{s.title}</span>
            <span className="text-[13px] leading-relaxed text-muted">{s.prompt}</span>
            <span className="label !normal-case !tracking-[0.06em]">{s.teaches}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        {[
          { n: "1", t: "You set the goal", d: "One sentence is enough. Ask follow-ups any time." },
          { n: "2", t: "Maestro orchestrates", d: "Context, delegation and tool calls stream in live." },
          { n: "3", t: "You approve", d: "Code runs and other consequential steps pause for you." },
        ].map((s) => (
          <div key={s.n} className="flex flex-col gap-1.5 border-t border-line-strong pt-3">
            <span className="display-pixel text-sm text-foreground">
              {s.n}. {s.t}
            </span>
            <span className="text-[13px] leading-relaxed text-muted">{s.d}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="label">On call</span>
        {ROSTER.map((m) => (
          <span key={m.id} className="flex items-center gap-1.5 text-[13px] text-muted-strong">
            <span className={`h-1.5 w-1.5 rounded-full ${m.role === "root" ? "bg-accent" : "bg-muted"}`} />
            {m.title}
          </span>
        ))}
      </div>
    </div>
  );
}
