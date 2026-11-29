"use client";

import { track } from "@vercel/analytics";

/** Cookie read by the `os-redesign` flag outside production (see flags.ts). */
export const UI_COOKIE = "mstrmnd-ui";

export function setUiPreference(mode: "redesign" | "classic") {
  document.cookie = `${UI_COOKIE}=${mode}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
}

/** The classic UI is dark-only: undo a light choice made in the redesign. */
export function ClassicThemeReset() {
  return (
    <script
      dangerouslySetInnerHTML={{ __html: `document.documentElement.dataset.theme="dark";` }}
    />
  );
}

export function TryNewUi() {
  return (
    <button
      type="button"
      onClick={() => {
        track("ui_switch", { to: "redesign" });
        setUiPreference("redesign");
        window.location.reload();
      }}
      className="label hover:text-foreground"
    >
      Try the new UI →
    </button>
  );
}
