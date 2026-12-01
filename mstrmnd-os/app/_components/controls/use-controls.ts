"use client";

import { useCallback, useMemo, useState } from "react";
import { coerceValues, defaultValues, type ControlSpec, type ControlValues } from "@/lib/controls";

/** Local state for a `ControlPanel`: values start at the declared defaults. */
export function useControlValues(controls: readonly ControlSpec[], initial?: ControlValues) {
  const [raw, setRaw] = useState<ControlValues>(() => coerceValues(controls, initial ?? defaultValues(controls)));
  const values = useMemo(() => coerceValues(controls, raw), [controls, raw]);
  const reset = useCallback(() => setRaw(defaultValues(controls)), [controls]);
  return { values, set: setRaw, reset } as const;
}
