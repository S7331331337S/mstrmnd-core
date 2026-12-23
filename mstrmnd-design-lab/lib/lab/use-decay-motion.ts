"use client";

/* useDecayMotion: zero-dependency hook. Counts visits in localStorage under
   "mstrmnd.motion-decay.<key>" and returns the entrance duration for the current
   visit. It schedules no timers or animation frames itself. */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  clearVisits,
  decayCurve,
  decayDuration,
  normalizeOptions,
  readVisits,
  writeVisits,
  type DecayOptions,
} from "./motion-decay";

const REDUCED = "(prefers-reduced-motion: reduce)";

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function useDecayMotion(key: string, options: Partial<DecayOptions> = {}) {
  const { initialMs, cutoffVisits } = normalizeOptions(options);
  const opts = useMemo(() => ({ initialMs, cutoffVisits }), [initialMs, cutoffVisits]);
  const [visits, setVisits] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // Read the stored count after mount so server and first client render match.
  useEffect(() => {
    setVisits(readVisits(safeStorage(), key));
    setHydrated(true);
    const mq = window.matchMedia(REDUCED);
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === "mstrmnd.motion-decay." + key) setVisits(readVisits(safeStorage(), key));
    };
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);

  /** Count one more visit and return the visit number and its duration. */
  const visit = useCallback(() => {
    const next = readVisits(safeStorage(), key) + 1;
    writeVisits(safeStorage(), key, next);
    setVisits(next);
    return { visit: next, durationMs: decayDuration(next, opts, reducedMotion) };
  }, [key, opts, reducedMotion]);

  const reset = useCallback(() => {
    clearVisits(safeStorage(), key);
    setVisits(0);
  }, [key]);

  const durationMs = decayDuration(visits, opts, reducedMotion);
  const nextDurationMs = decayDuration(visits + 1, opts, reducedMotion);
  const curve = useMemo(() => decayCurve(opts, reducedMotion), [opts, reducedMotion]);

  return { visits, durationMs, nextDurationMs, curve, reducedMotion, hydrated, visit, reset, options: opts };
}
