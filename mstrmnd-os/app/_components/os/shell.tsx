"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PixelWordmark } from "@/app/_components/pixel-wordmark";
import { Icon } from "./icons";
import { NAV } from "./nav";
import { ChatSessionsProvider, focusComposer, relativeTime, useChatSessions } from "./chat-sessions";
import { CommandPalette } from "./command-palette";
import { useTheme } from "./theme";
import { signOut } from "./sign-out";
import { trackOs } from "./analytics";

interface ShellUser {
  userId: string;
  email: string;
  name: string;
}

/** Routes that render edge-to-edge (the chat command center owns its own layout). */
const FULL_BLEED = new Set(["/", "/design"]);

export function AppShell({
  user,
  canSwitchUi = false,
  children,
}: {
  user: ShellUser;
  canSwitchUi?: boolean;
  children: ReactNode;
}) {
  return (
    <ChatSessionsProvider userId={user.userId}>
      <ShellFrame user={user} canSwitchUi={canSwitchUi}>
        {children}
      </ShellFrame>
    </ChatSessionsProvider>
  );
}

function isTypingTarget(el: EventTarget | null) {
  const node = el as HTMLElement | null;
  if (!node) return false;
  return node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName);
}

function ShellFrame({
  user,
  canSwitchUi,
  children,
}: {
  user: ShellUser;
  canSwitchUi: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const chats = useChatSessions();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    // Close the mobile drawer on navigation (render-time reset, no effect).
    setLastPath(pathname);
    setDrawerOpen(false);
  }
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => {
          if (!o) trackOs("command_palette_open", { source: "shortcut" });
          return !o;
        });
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        chats.newChat("shortcut");
      } else if (e.key === "/" && !mod && !isTypingTarget(e.target)) {
        e.preventDefault();
        focusComposer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chats]);

  const fullBleed = FULL_BLEED.has(pathname);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      <aside className="hidden w-[272px] shrink-0 border-r border-line bg-surface lg:flex">
        <Sidebar
          user={user}
          onOpenPalette={() => {
            trackOs("command_palette_open", { source: "sidebar" });
            setPaletteOpen(true);
          }}
        />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 scrim" onClick={() => setDrawerOpen(false)} />
          <aside
            className="drawer-in absolute inset-y-0 left-0 flex w-[86vw] max-w-[320px] border-r border-line bg-surface"
            aria-label="Navigation"
          >
            <Sidebar
              user={user}
              onOpenPalette={() => {
                trackOs("command_palette_open", { source: "drawer" });
                setDrawerOpen(false);
                setPaletteOpen(true);
              }}
              onClose={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-2 lg:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <button
            type="button"
            data-shot="menu"
            onClick={() => setDrawerOpen(true)}
            className="grid h-10 w-10 place-items-center text-muted-strong hover:text-foreground"
            aria-label="Open navigation"
          >
            <Icon name="menu" size={18} />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent pulse" />
            <PixelWordmark animate={false} />
          </Link>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => {
                trackOs("command_palette_open", { source: "header" });
                setPaletteOpen(true);
              }}
              className="grid h-10 w-10 place-items-center text-muted-strong hover:text-foreground"
              aria-label="Open command palette"
            >
              <Icon name="search" size={18} />
            </button>
            <button
              type="button"
              onClick={() => chats.newChat("header")}
              className="grid h-10 w-10 place-items-center text-muted-strong hover:text-foreground"
              aria-label="New chat"
            >
              <Icon name="plus" size={18} />
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          {fullBleed ? (
            children
          ) : (
            <div className="rise mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10">{children}</div>
          )}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={closePalette} canSwitchUi={canSwitchUi} />
    </div>
  );
}

export function Sidebar({
  user,
  onOpenPalette,
  onClose,
}: {
  user: ShellUser;
  onOpenPalette: () => void;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const chats = useChatSessions();
  const { theme, toggle } = useTheme();
  const [busy, setBusy] = useState(false);
  const label = user.name || user.email;
  const initials = label
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <div className="flex h-full w-full flex-col" data-shot="sidebar">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-accent pulse" />
          <PixelWordmark />
          <span className="label">/ OS</span>
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center text-muted hover:text-foreground"
            aria-label="Close navigation"
          >
            <Icon name="close" />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 p-3">
        <button
          type="button"
          onClick={() => chats.newChat("sidebar")}
          className="group flex h-10 items-center gap-2.5 border border-foreground bg-foreground px-3 text-sm font-medium text-accent-ink transition-opacity hover:opacity-90"
        >
          <Icon name="plus" />
          <span className="flex-1 text-left">New chat</span>
          <span className="mono text-[10px] opacity-60">⇧⌘O</span>
        </button>
        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-10 items-center gap-2.5 border border-line-strong px-3 text-sm text-muted transition-colors hover:border-foreground/40 hover:text-foreground"
        >
          <Icon name="search" />
          <span className="flex-1 text-left">Search or jump to…</span>
          <span className="kbd">⌘K</span>
        </button>
      </div>

      <nav className="flex flex-col px-3 pb-2" aria-label="Workspace">
        <span className="label px-2 pb-1.5 pt-2">Workspace</span>
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex h-9 items-center gap-3 px-2 text-sm transition-colors ${
                active
                  ? "bg-surface-2 text-foreground"
                  : "text-muted-strong hover:bg-surface-2/60 hover:text-foreground"
              }`}
            >
              {active && <span className="absolute inset-y-1.5 left-0 w-[2px] bg-accent" />}
              <Icon name={item.icon} className={active ? "text-foreground" : "text-muted"} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col border-t border-line">
        <div className="flex items-center justify-between px-5 pb-1.5 pt-4">
          <span className="label">Recent</span>
          <span className="label">{chats.sessions.length || ""}</span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {chats.hydrated && chats.sessions.length === 0 && (
            <li className="px-2 py-2 text-xs leading-relaxed text-faint">
              Conversations you start show up here, so you can pick any of them back up.
            </li>
          )}
          {chats.sessions.map((s) => {
            const active = s.sessionId === chats.activeId && pathname === "/";
            return (
              <li key={s.sessionId}>
                <button
                  type="button"
                  onClick={() => chats.select(s.sessionId, "sidebar")}
                  className={`group flex w-full items-center gap-2 px-2 py-2 text-left transition-colors ${
                    active ? "bg-surface-2 text-foreground" : "text-muted hover:bg-surface-2/60 hover:text-foreground"
                  }`}
                  title={s.title}
                >
                  <span
                    className={`h-1 w-1 shrink-0 rounded-full ${active ? "bg-accent" : "bg-line-strong group-hover:bg-muted"}`}
                  />
                  <span className="min-w-0 flex-1 truncate text-[13px]">
                    {s.title || "Untitled conversation"}
                  </span>
                  <span className="mono shrink-0 text-[10px] text-faint">{relativeTime(s.updatedAt)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="shrink-0 border-t border-line p-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center border border-line-strong bg-surface-2 mono text-[11px] text-foreground">
            {initials || "·"}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] text-foreground">{label}</span>
            <span className="truncate text-[11px] text-faint">{user.email}</span>
          </span>
          <button
            type="button"
            onClick={toggle}
            className="grid h-8 w-8 place-items-center text-muted hover:text-foreground"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await signOut(router);
            }}
            className="grid h-8 w-8 place-items-center text-muted hover:text-foreground disabled:opacity-40"
            aria-label="Sign out"
            title="Sign out"
          >
            <Icon name="signout" />
          </button>
        </div>
        <p className="label mt-3 px-0.5">
          Human approval is a hard stop
        </p>
      </div>
    </div>
  );
}
