"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/app/_components/ui/button";
import { Card, CardContent } from "@/app/_components/ui/card";
import { suggestRoute } from "@/lib/suggest-route";

/**
 * Custom 404 for the OS (core.mstrmnd.dev). Renders inside the root layout
 * only — the (app) shell does not apply to unmatched routes, so this page
 * carries its own minimal chrome and links back into the shell.
 *
 * Mstrmnd voice: plain, terse. The requested path is shown, a close route
 * is suggested when one exists, and the workspace is one click away.
 * Signed-out visitors hitting a deep link are redirected to /sign-in by
 * the existing session gate — that behavior is unchanged.
 */

const MAIN_ROUTES = [
  { href: "/workspace", label: "Workspace" },
  { href: "/", label: "Command" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/memory", label: "Third-Mind" },
  { href: "/runs", label: "Agents" },
  { href: "/cockpit", label: "Cockpit" },
] as const;

const ALL_ROUTES = [
  ...MAIN_ROUTES.map((r) => r.href),
  "/field",
  "/lab",
  "/labs",
  "/design",
  "/design-layer",
  "/plugins",
  "/sign-in",
  "/sign-up",
] as const;

export default function NotFound() {
  const pathname = usePathname();
  const suggestion = suggestRoute(pathname, ALL_ROUTES);
  const suggested = suggestion
    ? MAIN_ROUTES.find((r) => r.href === suggestion) ?? {
        href: suggestion,
        label: suggestion,
      }
    : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col items-start justify-center gap-8 px-6 py-24">
      <span className="label">MSTRMND OS · 404 — Not found</span>

      <div className="flex flex-col gap-4">
        <p className="font-mono text-7xl font-medium tracking-tight text-foreground sm:text-8xl">
          404
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
          No such route.
        </h1>
        <p className="max-w-xl leading-relaxed text-muted">
          {pathname ? (
            <>
              You asked for{" "}
              <span className="font-mono text-sm text-foreground">{pathname}</span>.{" "}
            </>
          ) : null}
          This route doesn&rsquo;t exist in the OS — it may have moved, or
          the link may be wrong. The workspace is still here.
        </p>
      </div>

      {suggested ? (
        <Card className="w-full">
          <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="leading-relaxed">
              <span className="text-muted">Did you mean </span>
              <Link
                href={suggested.href}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {suggested.label}
              </Link>
              <span className="text-muted">?</span>
            </p>
            <Button render={<Link href={suggested.href} />}>
              Go to {suggested.label} →
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3">
        <span className="label">Where to go instead</span>
        <nav className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-3" aria-label="Main pages">
          {MAIN_ROUTES.map((r) => (
            <Link
              key={r.href}
              href={r.href}
              className="text-sm text-foreground underline-offset-4 hover:underline"
            >
              {r.label}
            </Link>
          ))}
        </nav>
      </div>

      <Button size="lg" render={<Link href="/workspace" />}>
        Back to the workspace →
      </Button>
    </div>
  );
}
