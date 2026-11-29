import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chatSessionKey,
  clearAllChatSessions,
  isUnresumableSessionError,
  loadChatSession,
  saveChatSession,
  type KeyValueStorage,
} from "../lib/chat-session-store";

class MemoryStorage implements KeyValueStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

test("round-trips a session cursor per user, replaying from stream start", () => {
  const s = new MemoryStorage();
  saveChatSession(s, "u1", { sessionId: "sess_a", inbox: "ibx" });
  assert.deepEqual(loadChatSession(s, "u1"), {
    sessionId: "sess_a",
    streamIndex: 0,
    inbox: "ibx",
  });
  // Another user in the same browser never sees u1's session.
  assert.equal(loadChatSession(s, "u2"), null);
});

test("survives a simulated remount (tab switch / reload)", () => {
  const s = new MemoryStorage();
  saveChatSession(s, "u1", { sessionId: "sess_b" });
  // New component instance reads the same storage.
  assert.equal(loadChatSession(s, "u1")?.sessionId, "sess_b");
});

test("saving undefined (newSession) forgets the cursor", () => {
  const s = new MemoryStorage();
  saveChatSession(s, "u1", { sessionId: "sess_c" });
  saveChatSession(s, "u1", undefined);
  assert.equal(loadChatSession(s, "u1"), null);
});

test("malformed records are dropped", () => {
  const s = new MemoryStorage();
  s.setItem(chatSessionKey("u1"), "{not json");
  assert.equal(loadChatSession(s, "u1"), null);
  assert.equal(s.getItem(chatSessionKey("u1")), null);
  s.setItem(chatSessionKey("u1"), JSON.stringify({ v: 99, sessionId: "x" }));
  assert.equal(loadChatSession(s, "u1"), null);
});

test("clearAllChatSessions removes only Maestro keys", () => {
  const s = new MemoryStorage();
  saveChatSession(s, "u1", { sessionId: "a" });
  saveChatSession(s, "u2", { sessionId: "b" });
  s.setItem("other", "keep");
  clearAllChatSessions(s);
  assert.equal(s.length, 1);
  assert.equal(s.getItem("other"), "keep");
});

test("missing storage or user is a no-op", () => {
  assert.equal(loadChatSession(null, "u1"), null);
  assert.equal(loadChatSession(new MemoryStorage(), ""), null);
  saveChatSession(undefined, "u1", { sessionId: "a" });
});

test("throwing storage (private mode) never throws", () => {
  const bad: KeyValueStorage = {
    length: 0,
    key: () => null,
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  assert.equal(loadChatSession(bad, "u1"), null);
  saveChatSession(bad, "u1", { sessionId: "a" });
  clearAllChatSessions(bad);
});

test("classifies unresumable eve errors", () => {
  assert.equal(isUnresumableSessionError({ code: "session_expired", status: 410 }), true);
  assert.equal(isUnresumableSessionError({ code: "session_stranded", status: 409 }), true);
  assert.equal(isUnresumableSessionError({ code: "http_error", status: 404 }), true);
  assert.equal(isUnresumableSessionError({ code: "http_error", status: 503 }), false);
  assert.equal(isUnresumableSessionError({ code: "unauthorized", status: 401 }), false);
  assert.equal(isUnresumableSessionError(new Error("network")), false);
});

import {
  chatIndexKey,
  loadChatIndex,
  removeFromChatIndex,
  titleFromText,
  upsertChatIndex,
  CHAT_INDEX_LIMIT,
} from "../lib/chat-session-store";

test("session index: upsert keeps first title, orders by recency, scoped per user", () => {
  const s = new MemoryStorage();
  upsertChatIndex(s, "u1", { sessionId: "a", title: "First goal", updatedAt: 1 });
  upsertChatIndex(s, "u1", { sessionId: "b", title: "Second goal", updatedAt: 2 });
  // A later turn on "a" without a title bumps recency but keeps its title.
  const list = upsertChatIndex(s, "u1", { sessionId: "a", updatedAt: 3 });
  assert.deepEqual(
    list.map((e) => [e.sessionId, e.title]),
    [
      ["a", "First goal"],
      ["b", "Second goal"],
    ],
  );
  assert.deepEqual(loadChatIndex(s, "u2"), []);
  assert.deepEqual(
    removeFromChatIndex(s, "u1", "a").map((e) => e.sessionId),
    ["b"],
  );
});

test("session index: titles are one line and capped; list is capped", () => {
  assert.equal(titleFromText("  hello \n  world  "), "hello world");
  assert.ok(titleFromText("x".repeat(500)).length <= 80);
  const s = new MemoryStorage();
  for (let i = 0; i < CHAT_INDEX_LIMIT + 5; i++) {
    upsertChatIndex(s, "u1", { sessionId: `s${i}`, title: `t${i}`, updatedAt: i });
  }
  assert.equal(loadChatIndex(s, "u1").length, CHAT_INDEX_LIMIT);
});

test("session index: corrupt records are dropped and sign-out clears the index", () => {
  const s = new MemoryStorage();
  s.setItem(chatIndexKey("u1"), "{not json");
  assert.deepEqual(loadChatIndex(s, "u1"), []);
  assert.equal(s.getItem(chatIndexKey("u1")), null);
  upsertChatIndex(s, "u1", { sessionId: "a", title: "t" });
  saveChatSession(s, "u1", { sessionId: "a" });
  clearAllChatSessions(s);
  assert.equal(s.length, 0);
});
