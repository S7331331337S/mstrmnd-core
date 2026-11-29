/**
 * Browser-side persistence for the Maestro chat session cursor.
 *
 * eve already keeps the conversation durably on the server (Vercel Workflow
 * world, 30 idle days by default). What was missing is the *pointer* to it:
 * `useEveAgent()` was created with no `initialSession`, so every remount
 * (navigating to another nav tab and back, a reload, the browser discarding a
 * background tab) started a brand-new empty session. We save the cursor per
 * signed-in user and hand it back to `useEveAgent({ initialSession, resume })`,
 * which replays the session's stream from the server.
 *
 * Only the opaque session id (and eve's optional `inbox` routing hint) is
 * stored — never message content or credentials. The eve channel still
 * authenticates every request with the app session cookie.
 */

export const CHAT_SESSION_KEY_PREFIX = "mstrmnd:maestro-session:";
const VERSION = 1;

/** Shape accepted by `useEveAgent({ initialSession })`. */
export interface SavedChatSession {
  readonly sessionId: string;
  readonly streamIndex: number;
  readonly inbox?: string;
}

/** Minimal subset of the Web Storage API (lets tests pass a fake). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export function chatSessionKey(userId: string): string {
  return `${CHAT_SESSION_KEY_PREFIX}${userId}`;
}

/**
 * Read the saved cursor for this user. Returns null when nothing is saved or
 * the record is malformed (malformed records are removed). The stream index
 * is always reset to 0: we don't keep events locally, so the client must
 * replay the whole session from the server to rebuild the transcript.
 */
export function loadChatSession(
  storage: KeyValueStorage | null | undefined,
  userId: string,
): SavedChatSession | null {
  if (!storage || !userId) return null;
  const key = chatSessionKey(userId);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      (parsed as { v?: unknown }).v === VERSION &&
      typeof (parsed as { sessionId?: unknown }).sessionId === "string" &&
      (parsed as { sessionId: string }).sessionId.length > 0
    ) {
      const { sessionId, inbox } = parsed as { sessionId: string; inbox?: unknown };
      return typeof inbox === "string" && inbox.length > 0
        ? { sessionId, streamIndex: 0, inbox }
        : { sessionId, streamIndex: 0 };
    }
  } catch {
    // fall through: corrupt JSON
  }
  safeRemove(storage, key);
  return null;
}

/** Save (or, with `undefined`, forget) the cursor for this user. */
export function saveChatSession(
  storage: KeyValueStorage | null | undefined,
  userId: string,
  session: { sessionId: string; inbox?: string } | undefined | null,
): void {
  if (!storage || !userId) return;
  const key = chatSessionKey(userId);
  if (!session || !session.sessionId) {
    safeRemove(storage, key);
    return;
  }
  const record: { v: number; sessionId: string; inbox?: string } = {
    v: VERSION,
    sessionId: session.sessionId,
  };
  if (session.inbox) record.inbox = session.inbox;
  try {
    storage.setItem(key, JSON.stringify(record));
  } catch {
    // Quota / private mode: persistence is best-effort.
  }
}

/** Forget every saved Maestro cursor in this browser (used on sign-out). */
export function clearAllChatSessions(storage: KeyValueStorage | null | undefined): void {
  if (!storage) return;
  const keys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(CHAT_SESSION_KEY_PREFIX)) keys.push(k);
    }
  } catch {
    return;
  }
  for (const k of keys) safeRemove(storage, k);
}

/**
 * Errors after which a saved cursor can never be resumed, so the client should
 * drop it and start a fresh conversation instead of showing a dead chat.
 */
const UNRESUMABLE_CODES = new Set([
  "session_expired",
  "session_stranded",
  "session_version_unsupported",
  "forbidden",
]);

export function isUnresumableSessionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  if (typeof code === "string" && UNRESUMABLE_CODES.has(code)) return true;
  return status === 403 || status === 404 || status === 410;
}

function safeRemove(storage: KeyValueStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}
