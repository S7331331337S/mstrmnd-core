"use client";

import { useSyncExternalStore } from "react";

export type Experience = "mono" | "vivid";

export const EXPERIENCE_STORAGE_KEY = "mstrmnd:experience";

/** Runs before first paint so a saved vivid preference never flashes mono. */
export const EXPERIENCE_BOOT_SCRIPT = `try{if(localStorage.getItem("${EXPERIENCE_STORAGE_KEY}")==="vivid")document.documentElement.dataset.experience="vivid"}catch(e){}`;

const listeners = new Set<() => void>();

function read(): Experience {
  return document.documentElement.dataset.experience === "vivid" ? "vivid" : "mono";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setExperience(next: Experience) {
  document.documentElement.dataset.experience = next;
  try {
    localStorage.setItem(EXPERIENCE_STORAGE_KEY, next);
  } catch {
    // Private mode / storage disabled: the toggle still works for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function useExperience(): Experience {
  return useSyncExternalStore(subscribe, read, () => "mono");
}
