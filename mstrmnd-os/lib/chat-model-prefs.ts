/**
 * Per-chat model choice, kept in this browser next to the session cursor.
 * Keyed by eve session id; before a chat has an id (first message not sent
 * yet) the pick lives under `DRAFT` and moves to the real id once it exists.
 * The same prefix as the session cursor, so sign-out wipes these too.
 */
import { CHAT_SESSION_KEY_PREFIX, type KeyValueStorage } from "./chat-session-store";
import { sanitizeParams, sanitizeSlug, MODEL_HEADER, MODEL_PARAMS_HEADER, type ModelParams } from "./models/select";

export const DRAFT = "draft";
const VERSION = 1;

export interface ModelPref {
  model?: string;
  params: ModelParams;
}

export const EMPTY_PREF: ModelPref = { params: {} };

export function modelPrefKey(userId: string, sessionId: string): string {
  return `${CHAT_SESSION_KEY_PREFIX}model:${userId}:${sessionId}`;
}

export function loadModelPref(storage: KeyValueStorage | null | undefined, userId: string, sessionId: string | undefined): ModelPref {
  if (!storage || !userId) return EMPTY_PREF;
  try {
    const raw = storage.getItem(modelPrefKey(userId, sessionId ?? DRAFT));
    if (!raw) return EMPTY_PREF;
    const parsed = JSON.parse(raw) as { v?: unknown; model?: unknown; params?: unknown };
    if (parsed.v !== VERSION) return EMPTY_PREF;
    return { model: sanitizeSlug(parsed.model), params: sanitizeParams(parsed.params) };
  } catch {
    return EMPTY_PREF;
  }
}

export function saveModelPref(storage: KeyValueStorage | null | undefined, userId: string, sessionId: string | undefined, pref: ModelPref): void {
  if (!storage || !userId) return;
  const key = modelPrefKey(userId, sessionId ?? DRAFT);
  try {
    if (!pref.model && Object.keys(pref.params).length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify({ v: VERSION, model: pref.model, params: pref.params }));
  } catch {
    // best-effort
  }
}

/** Give the draft pick to the chat that was just created, and clear the draft. */
export function adoptDraft(storage: KeyValueStorage | null | undefined, userId: string, sessionId: string): ModelPref {
  const draft = loadModelPref(storage, userId, undefined);
  if (draft.model || Object.keys(draft.params).length > 0) {
    saveModelPref(storage, userId, sessionId, draft);
    saveModelPref(storage, userId, undefined, EMPTY_PREF);
  }
  return draft;
}

/** Headers eve forwards with a message; the channel validates them again server-side. */
export function modelHeaders(pref: ModelPref): Record<string, string> {
  const h: Record<string, string> = {};
  if (pref.model) h[MODEL_HEADER] = pref.model;
  if (Object.keys(pref.params).length > 0) h[MODEL_PARAMS_HEADER] = JSON.stringify(pref.params);
  return h;
}
