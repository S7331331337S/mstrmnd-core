"use client";

import { useCallback, useSyncExternalStore } from "react";
import { trackOs } from "./analytics";

export type ThemeChoice = "dark" | "light" | "system";
const KEY = "mstrmnd:theme";
const EVENT = "mstrmnd:theme-change";

function readChoice(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
}

function resolved(choice: ThemeChoice): "dark" | "light" {
  if (choice !== "system") return choice;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  mq.addEventListener("change", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
    mq.removeEventListener("change", cb);
  };
}

/** Theme preference persisted in localStorage; applied to <html data-theme>. */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => "dark" as ThemeChoice);
  const theme = useSyncExternalStore(
    subscribe,
    () => resolved(readChoice()),
    () => "dark" as const,
  );

  const setChoice = useCallback((next: ThemeChoice) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // private mode: still apply for this page
    }
    document.documentElement.dataset.theme = resolved(next);
    trackOs("theme_change", { theme: next });
    window.dispatchEvent(new Event(EVENT));
  }, []);

  const toggle = useCallback(() => {
    setChoice(resolved(readChoice()) === "dark" ? "light" : "dark");
  }, [setChoice]);

  return { choice, theme, setChoice, toggle };
}
