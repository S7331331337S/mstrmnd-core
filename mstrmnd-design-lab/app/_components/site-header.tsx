"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/overview", "Overview"],
  ["/shader", "Shader"],
  ["/lab/light-field", "Light field"],
  ["/gradients", "Gradients"],
  ["/states", "States"],
  ["/genui", "genUI"],
  ["/uisdk", "UI SDK"],
  ["/controls", "Controls"],
  ["/lab/chrome-bits", "Chrome Bits"],
  ["/lab/mixing-desk", "Mixing desk"],
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close on navigation and on Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open ]);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
        <Link href="/" className="display-pixel text-[13px] tracking-[0.14em] text-foreground">
          MSTRMND · DESIGN LAB
        </Link>
        {/* Desktop: flat nav row. */}
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {LINKS.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className="nav-item px-2.5 py-1 text-[12px] text-muted hover:text-foreground"
            >
              {label}
            </Link>
          ))}
        </nav>
        {/* Small screens: hamburger. */}
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--signal)] md:hidden"
          aria-expanded={open}
          aria-controls="lab-nav-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
        >
          <span aria-hidden className="flex flex-col items-center gap-[5px]">
            <span className={`block h-px w-4 bg-foreground transition-transform ${open ? "translate-y-[6px] rotate-45" : ""}`} />
            <span className={`block h-px w-4 bg-foreground transition-opacity ${open ? "opacity-0" : ""}`} />
            <span className={`block h-px w-4 bg-foreground transition-transform ${open ? "-translate-y-[6px] -rotate-45" : ""}`} />
          </span>
        </button>
      </div>
      <div className="spectrum-rail h-px w-full" aria-hidden />
      {open && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="fixed inset-0 top-[53px] cursor-default bg-background/60 md:hidden"
            onClick={() => setOpen(false)}
          />
          <nav id="lab-nav-menu" className="relative border-t border-line bg-background px-5 py-2 md:hidden" aria-label="Mobile">
            {LINKS.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : undefined}
                onClick={() => setOpen(false)}
                className="nav-item block px-1 py-2.5 text-[14px] text-muted hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
        </>
      )}
    </header>
  );
}
