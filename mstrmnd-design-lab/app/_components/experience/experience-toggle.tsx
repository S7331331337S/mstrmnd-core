"use client";

import { setExperience, useExperience } from "./experience-store";

export function ExperienceToggle() {
  const experience = useExperience();
  const vivid = experience === "vivid";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={vivid}
      aria-label="Vivid motion experience"
      onClick={() => setExperience(vivid ? "mono" : "vivid")}
      className="experience-toggle group flex min-h-11 shrink-0 items-center gap-2.5 px-2 text-[11px] uppercase tracking-[0.18em] text-muted-strong hover:text-foreground"
    >
      <span className="mono" aria-hidden>
        {vivid ? "Vivid" : "Mono"}
      </span>
      <span className="experience-toggle-track relative flex h-5 w-9 items-center border border-line-strong" aria-hidden>
        <span className="experience-toggle-thumb absolute left-0.5 h-3.5 w-3.5 bg-chrome" />
      </span>
    </button>
  );
}
