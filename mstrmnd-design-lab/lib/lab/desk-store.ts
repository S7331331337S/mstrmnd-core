/**
 * Desk state: control values plus an edit log tagged human / agent / undo,
 * with the agent's callId. Pure so the rules are easy to test:
 * - an agent write remembers the value from before the agent first touched it;
 * - a human write to that control hands it back to the human (no outline, undo skips it);
 * - undoAgent restores exactly the controls the agent still owns.
 */
import { DESK_DEFAULTS, DESK_KEYS, type DeskKey, type DeskValues } from "./desk-controls";

export type DeskEntry = {
  id: number;
  by: "human" | "agent" | "undo";
  key: DeskKey;
  from: number;
  to: number;
  callId?: string;
  status: "applied" | "skipped";
  note?: string;
};

export type DeskState = {
  values: DeskValues;
  /** Controls the agent owns right now, with their value before the agent's first write. */
  touched: Partial<Record<DeskKey, { before: number; callId: string }>>;
  log: DeskEntry[];
  seq: number;
};

export type DeskAction =
  | { type: "human"; key: DeskKey; value: number }
  | { type: "agent"; key: DeskKey; value: number; callId: string }
  | { type: "skip"; key: DeskKey; value: number; callId: string }
  | { type: "undoAgent" }
  | { type: "accept" };

export const initialDesk = (values: DeskValues = DESK_DEFAULTS): DeskState => ({ values: { ...values }, touched: {}, log: [], seq: 0 });

const LOG_CAP = 200;

function push(s: DeskState, e: Omit<DeskEntry, "id">, coalesce: (last: DeskEntry) => boolean): DeskState {
  const last = s.log[s.log.length - 1];
  if (last && coalesce(last)) {
    const log = s.log.slice(0, -1).concat({ ...last, to: e.to });
    return { ...s, log };
  }
  const log = s.log.concat({ ...e, id: s.seq + 1 }).slice(-LOG_CAP);
  return { ...s, log, seq: s.seq + 1 };
}

export function deskReducer(s: DeskState, a: DeskAction): DeskState {
  switch (a.type) {
    case "human": {
      const from = s.values[a.key];
      if (from === a.value && !s.touched[a.key]) return s;
      const touched = { ...s.touched };
      delete touched[a.key];
      const next = { ...s, values: { ...s.values, [a.key]: a.value }, touched };
      return push(next, { by: "human", key: a.key, from, to: a.value, status: "applied" }, (l) => l.by === "human" && l.key === a.key && l.status === "applied");
    }
    case "agent": {
      const from = s.values[a.key];
      const touched = s.touched[a.key] ? s.touched : { ...s.touched, [a.key]: { before: from, callId: a.callId } };
      const next = { ...s, values: { ...s.values, [a.key]: a.value }, touched: { ...touched, [a.key]: { ...touched[a.key]!, callId: a.callId } } };
      return push(next, { by: "agent", key: a.key, from, to: a.value, callId: a.callId, status: "applied" }, (l) => l.by === "agent" && l.key === a.key && l.callId === a.callId && l.status === "applied");
    }
    case "skip": {
      const cur = s.values[a.key];
      return push(
        s,
        { by: "agent", key: a.key, from: cur, to: a.value, callId: a.callId, status: "skipped", note: "skipped: you were holding it" },
        (l) => l.by === "agent" && l.key === a.key && l.callId === a.callId && l.status === "skipped",
      );
    }
    case "undoAgent": {
      let next: DeskState = { ...s, values: { ...s.values }, touched: {} };
      for (const key of DESK_KEYS) {
        const t = s.touched[key];
        if (!t) continue;
        const from = next.values[key];
        next.values[key] = t.before;
        next = push(next, { by: "undo", key, from, to: t.before, status: "applied" }, () => false);
      }
      return next;
    }
    case "accept":
      return { ...s, touched: {} };
  }
}

export const touchedKeys = (s: DeskState) => DESK_KEYS.filter((k) => s.touched[k]);
