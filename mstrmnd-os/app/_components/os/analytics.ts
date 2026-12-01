"use client";

import { track } from "@vercel/analytics";

/**
 * Vercel Web Analytics custom events. Props are coarse and never include
 * message content, emails or ids. (Custom events need a Pro/Enterprise team;
 * on other plans `track` is a harmless no-op.)
 */
export type OsEvent =
  | "chat_send"
  | "approval_decision"
  | "new_chat"
  | "session_switch"
  | "command_palette_open"
  | "theme_change"
  | "ui_switch"
  | "attachment_add"
  | "attachment_error"
  | "genui_reply"
  | "model_pick"
  | "controls_apply";

export function trackOs(name: OsEvent, props?: Record<string, string | number | boolean>) {
  try {
    track(name, props);
  } catch {
    // analytics must never break the UI
  }
}
