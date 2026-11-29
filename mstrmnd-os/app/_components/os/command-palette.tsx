"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, type IconName } from "./icons";
import { NAV, STARTERS } from "./nav";
import { focusComposer, relativeTime, useOptionalChatSessions } from "./chat-sessions";
import { useTheme } from "./theme";
import { signOut } from "./sign-out";
import { setUiPreference } from "@/app/_components/classic/ui-switch";
import { trackOs } from "./analytics";

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: IconName;
  shortcut?: string[];
  run: () => void;
}

/** ⌘K — every destination and action, keyboard-first. */
export function CommandPalette({
  open,
  onClose,
  canSwitchUi = false,
}: {
  open: boolean;
  onClose: () => void;
  canSwitchUi?: boolean;
}) {
  const router = useRouter();
  const chats = useOptionalChatSessions();
  const { theme, toggle } = useTheme();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<Item[]>(() => {
    const close = (fn: () => void) => () => {
      onClose();
      fn();
    };
    const list: Item[] = [
      {
        id: "new",
        group: "Actions",
        label: "New chat",
        hint: "Start a fresh conversation with Maestro",
        icon: "plus",
        shortcut: ["⇧", "⌘", "O"],
        run: close(() => chats?.newChat("cmdk")),
      },
      {
        id: "focus",
        group: "Actions",
        label: "Ask Maestro…",
        hint: "Jump to the composer",
        icon: "spark",
        shortcut: ["/"],
        run: close(() => {
          router.push("/");
          setTimeout(() => focusComposer(), 60);
        }),
      },
      {
        id: "theme",
        group: "Actions",
        label: theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        icon: theme === "dark" ? "sun" : "moon",
        run: close(toggle),
      },
      ...NAV.map<Item>((n) => ({
        id: `nav:${n.href}`,
        group: "Go to",
        label: n.label,
        hint: n.hint,
        icon: n.icon,
        run: close(() => router.push(n.href)),
      })),
      ...(chats?.sessions ?? []).slice(0, 8).map<Item>((s) => ({
        id: `chat:${s.sessionId}`,
        group: "Recent conversations",
        label: s.title || "Untitled conversation",
        hint: relativeTime(s.updatedAt),
        icon: "history",
        run: close(() => chats?.select(s.sessionId, "cmdk")),
      })),
      ...STARTERS.map<Item>((s, i) => ({
        id: `starter:${i}`,
        group: "Try",
        label: s.title,
        hint: s.teaches,
        icon: "corner",
        run: close(() => {
          router.push("/");
          setTimeout(() => focusComposer(s.prompt), 60);
        }),
      })),
      ...(canSwitchUi
        ? [
            {
              id: "classic",
              group: "Account",
              label: "Switch to classic UI",
              hint: "Preview only · os-redesign flag",
              icon: "history" as const,
              run: close(() => {
                trackOs("ui_switch", { to: "classic" });
                setUiPreference("classic");
                window.location.reload();
              }),
            },
          ]
        : []),
      {
        id: "signout",
        group: "Account",
        label: "Sign out",
        icon: "signout",
        run: close(() => void signOut(router)),
      },
    ];
    return list;
  }, [canSwitchUi, chats, onClose, router, theme, toggle]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const tokens = q.split(/\s+/);
    return items.filter((it) => {
      const hay = `${it.label} ${it.hint ?? ""} ${it.group}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [items, query]);

  const active = Math.min(cursor, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => inputRef.current?.focus());
    return () => prev?.focus?.();
  }, [open]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  let lastGroup = "";
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[12vh] scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="pop w-full max-w-[620px] border border-line-strong bg-surface"
        style={{ boxShadow: "var(--shadow-pop)" }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(Math.min(c, filtered.length - 1) + 1, filtered.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(Math.min(c, filtered.length - 1) - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            filtered[active]?.run();
          }
        }}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Icon name="search" className="text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            placeholder="Search actions, pages, conversations…"
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={filtered[active] ? `cmdk-${filtered[active].id}` : undefined}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none focus-visible:outline-none placeholder:text-faint"
          />
          <span className="kbd">esc</span>
        </div>
        <div
          ref={listRef}
          id="cmdk-list"
          role="listbox"
          className="max-h-[min(440px,60dvh)] overflow-y-auto p-1.5"
        >
          {filtered.length === 0 && (
            <p className="px-3 py-10 text-center text-sm text-muted">
              Nothing matches “{query}”. Press <span className="kbd">esc</span> and ask Maestro instead.
            </p>
          )}
          {filtered.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const selected = i === active;
            return (
              <div key={it.id}>
                {header && <div className="label px-3 pb-1.5 pt-3">{header}</div>}
                <button
                  id={`cmdk-${it.id}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-index={i}
                  onMouseMove={() => setCursor(i)}
                  onClick={() => it.run()}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                    selected ? "bg-surface-3 text-foreground" : "text-muted-strong"
                  }`}
                >
                  <Icon name={it.icon} className={selected ? "text-foreground" : "text-muted"} />
                  <span className="min-w-0 flex-1 truncate text-sm">{it.label}</span>
                  {it.hint && (
                    <span className="hidden max-w-[45%] truncate text-xs text-faint sm:inline">
                      {it.hint}
                    </span>
                  )}
                  {it.shortcut && (
                    <span className="hidden items-center gap-1 sm:flex">
                      {it.shortcut.map((k) => (
                        <span key={k} className="kbd">
                          {k}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <span className="flex items-center gap-2 text-[11px] text-faint">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navigate <span className="kbd">↵</span> open
          </span>
          <span className="label">MSTRMND OS</span>
        </div>
      </div>
    </div>
  );
}
