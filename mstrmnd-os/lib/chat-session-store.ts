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

// ---------------------------------------------------------------------------
// Session index (redesign): a short, per-user list of recent conversations so
// the sidebar and ⌘K can switch between them. Each entry keeps the opaque
// session id, a short title (the first ~80 chars of the operator's first
// message, so the list is recognisable) and a last-active timestamp. It lives
// under the same key prefix, so `clearAllChatSessions` wipes it on sign-out.
// The transcript itself is never stored here; eve replays it from the server.
// ---------------------------------------------------------------------------

export interface ChatSessionIndexEntry {
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: number;
}

const INDEX_VERSION = 1;
export const CHAT_INDEX_LIMIT = 30;
export const CHAT_TITLE_MAX = 80;

export function chatIndexKey(userId: string): string {
  return `${CHAT_SESSION_KEY_PREFIX}index:${userId}`;
}

/** Normalise a message into a one-line sidebar title. */
export function titleFromText(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= CHAT_TITLE_MAX) return line;
  return `${line.slice(0, CHAT_TITLE_MAX - 1).trimEnd()}…`;
}

export function loadChatIndex(
  storage: KeyValueStorage | null | undefined,
  userId: string,
): ChatSessionIndexEntry[] {
  if (!storage || !userId) return [];
  const key = chatIndexKey(userId);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; items?: unknown };
    if (parsed && parsed.v === INDEX_VERSION && Array.isArray(parsed.items)) {
      return parsed.items
        .filter(
          (e): e is ChatSessionIndexEntry =>
            !!e &&
            typeof e === "object" &&
            typeof (e as ChatSessionIndexEntry).sessionId === "string" &&
            (e as ChatSessionIndexEntry).sessionId.length > 0 &&
            typeof (e as ChatSessionIndexEntry).title === "string" &&
            typeof (e as ChatSessionIndexEntry).updatedAt === "number",
        )
        .map((e) => ({
          sessionId: e.sessionId,
          title: titleFromText(e.title),
          updatedAt: e.updatedAt,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, CHAT_INDEX_LIMIT);
    }
  } catch {
    // corrupt JSON: fall through
  }
  safeRemove(storage, key);
  return [];
}

function writeChatIndex(
  storage: KeyValueStorage,
  userId: string,
  items: ChatSessionIndexEntry[],
): void {
  try {
    storage.setItem(
      chatIndexKey(userId),
      JSON.stringify({ v: INDEX_VERSION, items: items.slice(0, CHAT_INDEX_LIMIT) }),
    );
  } catch {
    // best-effort
  }
}

/**
 * Insert or refresh one conversation. An empty `title` keeps the existing
 * title (so later turns don't rename a chat). Returns the new list.
 */
export function upsertChatIndex(
  storage: KeyValueStorage | null | undefined,
  userId: string,
  entry: { sessionId: string; title?: string; updatedAt?: number },
): ChatSessionIndexEntry[] {
  if (!storage || !userId || !entry.sessionId) return loadChatIndex(storage, userId);
  const items = loadChatIndex(storage, userId);
  const existing = items.find((e) => e.sessionId === entry.sessionId);
  const title = entry.title ? titleFromText(entry.title) : existing?.title ?? "";
  const next: ChatSessionIndexEntry = {
    sessionId: entry.sessionId,
    title,
    updatedAt: entry.updatedAt ?? Date.now(),
  };
  const rest = items.filter((e) => e.sessionId !== entry.sessionId);
  const list = [next, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
  writeChatIndex(storage, userId, list);
  return list.slice(0, CHAT_INDEX_LIMIT);
}

/** Drop one conversation from the list (e.g. it can no longer be resumed). */
export function removeFromChatIndex(
  storage: KeyValueStorage | null | undefined,
  userId: string,
  sessionId: string,
): ChatSessionIndexEntry[] {
  if (!storage || !userId) return [];
  const list = loadChatIndex(storage, userId).filter((e) => e.sessionId !== sessionId);
  writeChatIndex(storage, userId, list);
  return list;
}
