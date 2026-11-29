"use client";

import { clearAllChatSessions } from "@/lib/chat-session-store";

/** Same contract as the old UserMenu: end the app session, then forget saved chats. */
export async function signOut(router: { replace: (h: string) => void; refresh: () => void }) {
  await fetch("/api/auth/signout", { method: "POST" });
  try {
    clearAllChatSessions(window.localStorage);
  } catch {
    // storage unavailable: nothing saved to clear
  }
  router.replace("/sign-in");
  router.refresh();
}
