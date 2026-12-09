"use client";

import Link from "next/link";
import { AsciiMark } from "@/app/_components/ascii-mark";
import { useState } from "react";
import { ChromeButton } from "@/app/design-layer";

/**
 * Early-access request form. Posts to the public POST /api/early-access
 * endpoint; the server stores the email in the OS Postgres waitlist. The
 * response is identical whether the email was new or already listed, so the
 * form never reveals who already asked.
 */
export function EarlyAccessForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <AsciiMark fit className="-mx-1" />
      <div className="flex flex-col gap-1">
        <span className="label-legible">Early access</span>
        <h1 className="display-pixel text-xl font-medium tracking-tight text-foreground">
          Request early access
        </h1>
        <p className="text-sm text-muted">
          MSTRMND OS is in private early access for the team. Leave your email
          and we&rsquo;ll open the door when a spot is ready.
        </p>
      </div>

      {done ? (
        <p role="status" className="flex flex-col gap-1 border border-line-strong p-4">
          <span className="label-legible !text-signal">You&rsquo;re on the list</span>
          <span className="text-sm text-muted">
            We&rsquo;ll reach out to {email} when early access opens up.
          </span>
        </p>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError(null);
            try {
              const res = await fetch("/api/early-access", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
              setDone(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Something went wrong.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="label-legible">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              placeholder="you@company.com"
              className="bg-transparent border border-line px-3 py-2 text-sm placeholder:text-muted outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground mono"
            />
          </label>

          {error && (
            <span role="alert" className="label-legible !text-danger">
              {error}
            </span>
          )}

          <ChromeButton
            type="submit"
            disabled={busy}
            className="mt-1 display-pixel px-3 py-2 text-sm font-medium disabled:opacity-50"
          >
            {busy ? "Requesting…" : "Request early access"}
          </ChromeButton>
        </form>
      )}

      <p className="text-sm text-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="text-signal hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
