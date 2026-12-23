/* Adaptive Motion Decay: pure logic for /lab/motion-decay.
   A panel entrance whose duration shrinks on every visit until visit N, where it
   becomes instant (0ms). Visit 1 plays the full initial duration; the drop from
   visit 1 to visit N is linear, which gives the spec's example curve:
   420ms -> 315ms -> 210ms -> 105ms -> 0ms (instant) for initialMs 420, N 5. */

export const INITIAL_MS = { min: 100, max: 600, default: 420, step: 5 } as const;
export const CUTOFF_VISITS = { min: 2, max: 10, default: 5, step: 1 } as const;

export const STORAGE_PREFIX = "mstrmnd.motion-decay.";

export type DecayOptions = { initialMs: number; cutoffVisits: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function normalizeOptions(o: Partial<DecayOptions> | undefined): DecayOptions {
  const i = Number(o?.initialMs);
  const n = Number(o?.cutoffVisits);
  return {
    initialMs: Number.isFinite(i) ? clamp(Math.round(i), INITIAL_MS.min, INITIAL_MS.max) : INITIAL_MS.default,
    cutoffVisits: Number.isFinite(n) ? clamp(Math.round(n), CUTOFF_VISITS.min, CUTOFF_VISITS.max) : CUTOFF_VISITS.default,
  };
}

/** Duration in ms for a 1-based visit. Visit 0 (no visit yet) reports the initial duration. */
export function decayDuration(visit: number, opts: DecayOptions, reducedMotion = false): number {
  const { initialMs, cutoffVisits: n } = normalizeOptions(opts);
  if (reducedMotion) return 0;
  if (visit <= 0) return initialMs;
  if (visit >= n) return 0;
  return Math.round((initialMs * (n - visit)) / (n - 1));
}

/** Durations for visits 1..N, for the curve readout. */
export function decayCurve(opts: DecayOptions, reducedMotion = false): number[] {
  const { cutoffVisits: n } = normalizeOptions(opts);
  return Array.from({ length: n }, (_, i) => decayDuration(i + 1, opts, reducedMotion));
}

export function formatCurve(curve: number[]): string {
  return curve.map((d, i) => (d === 0 && i === curve.length - 1 ? "0ms (instant)" : d + "ms")).join(" → ");
}

/* ------------------------------------------------------------ persistence */

export type StorageLike = {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
};

export const storageKey = (key: string) => STORAGE_PREFIX + key;

export function readVisits(storage: StorageLike | null | undefined, key: string): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(storageKey(key));
    if (raw == null) return 0;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeVisits(storage: StorageLike | null | undefined, key: string, visits: number): void {
  if (!storage) return;
  try {
    storage.setItem(storageKey(key), String(Math.max(0, Math.floor(visits))));
  } catch {
    /* storage blocked: the counter still works for this session */
  }
}

export function clearVisits(storage: StorageLike | null | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(storageKey(key));
  } catch {
    /* ignore */
  }
}
