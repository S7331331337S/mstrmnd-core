"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ProposalCard, ProposalSkeleton } from "@/app/_components/labs/proposal-card";
import {
  ACCEPTED_MIME,
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  toMarkdown,
  type ExtractResponse,
} from "@/lib/labs/brief-schema";
import { FALLBACK_CAP_RESET_COPY, formatCapResetCopy, withoutResetClause } from "@/lib/labs/cap-reset-copy";

type State =
  | { kind: "idle" }
  | { kind: "loading"; label: string }
  | { kind: "success"; data: ExtractResponse }
  | { kind: "error"; message: string }
  | { kind: "limit"; message: string };

const SAMPLES = [
  { id: "email", label: "Email (text)", file: "labs-brief-1-northwind.txt", type: "text/plain" },
  { id: "shot", label: "Screenshot (PNG)", file: "labs-brief-2-halcyon.png", type: "image/png" },
  { id: "pdf", label: "Brief (PDF)", file: "labs-brief-3-larkspur.pdf", type: "application/pdf" },
] as const;

export function BriefExtractor() {
  const uid = useId();
  const [state, setState] = useState<State>({ kind: "idle" });
  const [text, setText] = useState("");
  const [drag, setDrag] = useState(false);
  const [remaining, setRemaining] = useState<{ n: number; of: number } | null>(null);
  const [cardStatus, setCardStatus] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const resetCopy = useSyncExternalStore(
    () => () => {},
    () => formatCapResetCopy(),
    () => FALLBACK_CAP_RESET_COPY,
  );

  useEffect(() => {
    fetch("/api/labs/extract")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setRemaining({ n: d.remainingToday, of: d.dailyLimit }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (state.kind !== "loading") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state.kind]);

  const run = useCallback(async (body: BodyInit, headers: Record<string, string>, label: string) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setCardStatus("");
    setElapsed(0);
    setState({ kind: "loading", label });
    try {
      const res = await fetch("/api/labs/extract", { method: "POST", body, headers, signal: ac.signal });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) {
        setState({ kind: "limit", message: withoutResetClause(data.message ?? "Today's demo runs are used up.") });
        setRemaining((r) => (r ? { ...r, n: 0 } : r));
        return;
      }
      if (!res.ok) {
        setState({ kind: "error", message: data.message ?? "Something went wrong. Try again." });
        return;
      }
      const ok = data as ExtractResponse;
      setRemaining({ n: ok.demo.remainingToday, of: ok.demo.dailyLimit });
      setState({ kind: "success", data: ok });
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setState({ kind: "error", message: "We couldn't reach the server. Check your connection and try again." });
    }
  }, []);

  const runFile = useCallback(
    (file: File) => {
      if (!(ACCEPTED_MIME as readonly string[]).includes(file.type)) {
        setState({ kind: "error", message: "That file type isn't supported. Use a PDF, PNG, JPG or plain-text file." });
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setState({ kind: "error", message: "That file is over 5 MB. Try a smaller file or paste the text." });
        return;
      }
      const form = new FormData();
      form.set("file", file);
      void run(form, {}, "Reading your brief");
    },
    [run],
  );

  const runSample = async (s: (typeof SAMPLES)[number]) => {
    try {
      const blob = await (await fetch(`/samples/${s.file}`)).blob();
      runFile(new File([blob], s.file, { type: s.type }));
    } catch {
      setState({ kind: "error", message: "We couldn't load that sample. Try again." });
    }
  };

  const busy = state.kind === "loading";
  const exhausted = remaining?.n === 0;
  const tooLong = text.length > MAX_TEXT_CHARS;

  const copyJson = async () => {
    if (state.kind !== "success") return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(state.data.proposal, null, 2));
      setCardStatus("JSON copied.");
    } catch {
      setCardStatus("Clipboard is blocked in this browser.");
    }
  };
  const exportMd = () => {
    if (state.kind !== "success") return;
    const url = URL.createObjectURL(new Blob([toMarkdown(state.data.proposal)], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "proposal-skeleton.md";
    a.click();
    URL.revokeObjectURL(url);
    setCardStatus("Markdown downloaded.");
  };

  return (
    <div className="bx-root min-h-dvh">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <span className="label-legible">MSTRMND · Labs</span>
        <span className="bx-badge" data-testid="demo-badge">
          Demo mode{remaining ? ` · ${remaining.n} of ${remaining.of} runs left today` : ""}
        </span>
      </header>

      <main className="mx-auto max-w-5xl px-5 pb-24 pt-8 sm:px-8 sm:pt-14">
        <h1 className="bx-title text-4xl font-medium tracking-tight sm:text-6xl">Brief in, proposal out.</h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-strong sm:text-lg">
          Drop a client brief as a PDF, a screenshot or pasted text. A one-page proposal skeleton comes back in seconds.
        </p>

        <div className="mt-10 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
          <div
            className="bx-drop"
            data-drag={drag ? "" : undefined}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files?.[0];
              if (f && !busy && !exhausted) runFile(f);
            }}
          >
            <p className="text-lg text-foreground">Drop a brief here</p>
            <p className="mt-1 text-sm text-muted-strong">PDF, PNG, JPG or text. Up to 5 MB.</p>
            <input
              ref={fileRef}
              id={`${uid}-file`}
              type="file"
              className="sr-only"
              accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) runFile(f);
              }}
              disabled={busy || exhausted}
            />
            <button type="button" className="bx-btn mt-5" onClick={() => fileRef.current?.click()} disabled={busy || exhausted}>
              Choose a file
            </button>
            <div className="mt-6">
              <p className="label-legible">No brief handy? Try a sample</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SAMPLES.map((s) => (
                  <button key={s.id} type="button" className="bx-chip" onClick={() => runSample(s)} disabled={busy || exhausted}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <form
            className="bx-paste"
            onSubmit={(e) => {
              e.preventDefault();
              void run(JSON.stringify({ text }), { "Content-Type": "application/json" }, "Reading your brief");
            }}
          >
            <label htmlFor={`${uid}-text`} className="text-lg text-foreground">
              Or paste the text
            </label>
            <textarea
              id={`${uid}-text`}
              className="bx-textarea mt-3"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste an email, a call summary or a requirements doc."
              aria-describedby={`${uid}-count`}
              disabled={busy || exhausted}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <span id={`${uid}-count`} className={`tabular text-xs ${tooLong ? "text-danger" : "text-muted-strong"}`}>
                {text.length.toLocaleString("en-US")} / {MAX_TEXT_CHARS.toLocaleString("en-US")}
              </span>
              <button type="submit" className="bx-btn bx-btn-primary" disabled={busy || exhausted || text.trim().length < 20 || tooLong}>
                {busy ? "Working…" : "Build the proposal"}
              </button>
            </div>
          </form>
        </div>

        <div ref={resultRef} tabIndex={-1} className="mt-10 outline-none" aria-live="off">
          {state.kind === "idle" && !exhausted && (
            <div className="bx-empty">
              <p className="text-base text-foreground">Your proposal skeleton will appear here.</p>
              <p className="mt-1 text-sm text-muted-strong">
                Goals, budget, deadlines, stack, people, risks and open questions, pulled from the brief and laid out on one page.
              </p>
            </div>
          )}
          {state.kind === "loading" && (
            <div role="status" aria-live="polite">
              <p className="mb-4 text-sm text-muted-strong">
                {state.label}… <span className="tabular">{elapsed}s</span>
              </p>
              <ProposalSkeleton />
            </div>
          )}
          {state.kind === "error" && (
            <div role="alert" className="bx-alert">
              <p className="text-base text-foreground">{state.message}</p>
              <button type="button" className="bx-btn mt-4" onClick={() => setState({ kind: "idle" })}>
                Dismiss
              </button>
            </div>
          )}
          {(state.kind === "limit" || (exhausted && state.kind !== "success")) && (
            <div role="status" className="bx-alert" data-testid="limit-state">
              <p className="text-base text-foreground">Demo limit reached</p>
              <p className="mt-1 text-sm text-muted-strong">
                {state.kind === "limit" ? state.message : "Today's demo runs are used up."} {resetCopy}.
              </p>
            </div>
          )}
          {state.kind === "success" && (
            <ProposalCard
              proposal={state.data.proposal}
              confidence={state.data.confidence}
              onCopyJson={copyJson}
              onExportMarkdown={exportMd}
              status={cardStatus}
            />
          )}
        </div>
      </main>
    </div>
  );
}
