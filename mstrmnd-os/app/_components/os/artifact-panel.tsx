"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/app/_components/ui/badge";
import { Button } from "@/app/_components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/_components/ui/card";
import { Input } from "@/app/_components/ui/input";
import { ScrollArea } from "@/app/_components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/app/_components/ui/tabs";
import { Textarea } from "@/app/_components/ui/textarea";
import { Icon } from "./icons";
import type { Artifact, ArtifactKind } from "@/lib/artifacts";

/**
 * The artifacts side panel for Maestro chat: the canvas on production code.
 *
 * Lists the current session's artifacts, shows the selected one's content,
 * and lets the operator edit + save (PATCH) or create a new one (POST).
 * Code artifacts show their source path — the real file they map to — and
 * the factory PR + review flow is the motion around this canvas: edits here
 * save to the artifact, they do not open a PR in this slice.
 *
 * Loading state (catalog S14, Gemini-style image-gen): a generating artifact
 * materialises as a glowing speckled dotted gradient — the loading state IS
 * the experience. CSS-only (radial-gradient dots + mint glow), no spinner,
 * no new deps. Used while the list first loads and while a new artifact is
 * being created.
 */

type KindFilter = "all" | ArtifactKind;

const KIND_LABEL: Record<ArtifactKind, string> = { text: "Text", code: "Code", sheet: "Sheet" };

function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * A generating artifact materialising: speckled dotted gradient + glow.
 * Pure CSS — layered radial-gradient dot fields in chrome/silver with a
 * mint signal glow that breathes as the content arrives.
 */
export function GeneratingArtifact({ label = "Materialising…" }: { label?: string }) {
  return (
    <div className="relative overflow-hidden border border-line bg-surface px-3 py-4" data-generating-artifact aria-busy="true">
      <style>{`
        @keyframes artifact-materialise {
          0% { opacity: 0.35; background-position: 0 0, 0 0, 0 0; }
          50% { opacity: 1; background-position: 6px 3px, -4px 6px, 0 0; }
          100% { opacity: 0.35; background-position: 0 0, 0 0, 0 0; }
        }
        @keyframes artifact-glow {
          0%, 100% { opacity: 0.35; }
          50% { opacity: 0.9; }
        }
      `}</style>
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(circle, var(--foreground) 1px, transparent 1.4px), radial-gradient(circle, var(--signal) 1px, transparent 1.4px), radial-gradient(120px 60px at 50% 50%, color-mix(in srgb, var(--signal) 22%, transparent), transparent 70%)",
          backgroundSize: "14px 14px, 22px 22px, 100% 100%",
          animation: "artifact-materialise 2.4s ease-in-out infinite",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-8"
        style={{
          background: "radial-gradient(closest-side, color-mix(in srgb, var(--signal) 18%, transparent), transparent)",
          animation: "artifact-glow 2.4s ease-in-out infinite",
        }}
      />
      <div className="relative flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-signal" />
        <span className="text-[13px] text-foreground">{label}</span>
      </div>
      <div className="relative mt-3 flex flex-col gap-2">
        <div className="h-3 w-2/3 bg-surface-2" />
        <div className="h-3 w-full bg-surface-2" />
        <div className="h-3 w-1/2 bg-surface-2" />
      </div>
    </div>
  );
}

export function ArtifactPanel({ sessionId, onClose }: { sessionId?: string; onClose?: () => void }) {
  const [artifacts, setArtifacts] = useState<Artifact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<KindFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ title: string; content: string; sourcePath: string; kind: ArtifactKind } | null>(null);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) {
      setArtifacts([]);
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/artifacts?sessionId=${encodeURIComponent(sessionId)}`);
      const body = (await res.json()) as { artifacts?: Artifact[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not load artifacts.");
      setArtifacts(body.artifacts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load artifacts.");
      setArtifacts([]);
    }
  }, [sessionId]);

  useEffect(() => {
    setArtifacts(null);
    setSelectedId(null);
    setDraft(null);
    void load();
  }, [load]);

  const selected = useMemo(
    () => artifacts?.find((a) => a.id === selectedId) ?? null,
    [artifacts, selectedId],
  );

  const select = (artifact: Artifact) => {
    setSelectedId(artifact.id);
    setDraft({ title: artifact.title, content: artifact.content, sourcePath: artifact.sourcePath ?? "", kind: artifact.kind });
    setNotice(null);
  };

  const filtered = useMemo(
    () => (artifacts ?? []).filter((a) => filter === "all" || a.kind === filter),
    [artifacts, filter],
  );

  const dirty =
    draft !== null &&
    selected !== null &&
    (draft.title !== selected.title || draft.content !== selected.content || (draft.sourcePath || "") !== (selected.sourcePath ?? ""));

  const save = async () => {
    if (!selected || !draft || !dirty || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/artifacts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: selected.id,
          title: draft.title,
          content: draft.content,
          sourcePath: draft.sourcePath,
        }),
      });
      const body = (await res.json()) as { artifact?: Artifact; error?: string };
      if (!res.ok || !body.artifact) throw new Error(body.error ?? "Could not save.");
      setArtifacts((list) => (list ?? []).map((a) => (a.id === body.artifact!.id ? body.artifact! : a)));
      setDraft({ title: body.artifact.title, content: body.artifact.content, sourcePath: body.artifact.sourcePath ?? "", kind: body.artifact.kind });
      setNotice(`Saved · v${body.artifact.version}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const createNew = async () => {
    if (!sessionId || creating) return;
    setCreating(true);
    setNotice(null);
    try {
      const res = await fetch("/api/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, kind: "text", title: "Untitled document", content: "" }),
      });
      const body = (await res.json()) as { artifact?: Artifact; error?: string };
      if (!res.ok || !body.artifact) throw new Error(body.error ?? "Could not create the artifact.");
      setArtifacts((list) => [body.artifact!, ...(list ?? [])]);
      setFilter("all");
      select(body.artifact);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create the artifact.");
    } finally {
      setCreating(false);
    }
  };

  const remove = async () => {
    if (!selected || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/artifacts?id=${encodeURIComponent(selected.id)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? "Could not delete.");
      }
      setArtifacts((list) => (list ?? []).filter((a) => a.id !== selected.id));
      setSelectedId(null);
      setDraft(null);
      setNotice("Deleted.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not delete.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card className="flex h-full min-h-0 flex-col overflow-hidden rounded-none border-0 ring-0" data-artifact-panel>
      <CardHeader className="shrink-0 border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Icon name="file" size={13} className="text-muted-strong" />
          <CardTitle className="min-w-0 flex-1 truncate text-[13px]">Artifacts</CardTitle>
          {artifacts !== null && artifacts.length > 0 && (
            <Badge variant="outline">{artifacts.length}</Badge>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={createNew} disabled={!sessionId || creating} className="h-7 px-2 text-xs">
            <Icon name="plus" size={12} /> New
          </Button>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close artifacts" className="grid h-7 w-7 place-items-center text-muted hover:text-foreground">
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
        <p className="text-[11.5px] leading-snug text-muted">
          The canvas on production code — code artifacts map to real files. The factory PR + review flow moves around
          this canvas; edits here save to the artifact, they don&apos;t open a PR in this slice.
        </p>
      </CardHeader>

      {!sessionId ? (
        <CardContent className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
          <Icon name="file" size={18} className="text-faint" />
          <p className="text-[13px] text-foreground">No conversation yet</p>
          <p className="text-xs leading-relaxed text-muted">Artifacts attach to a chat session. Send a message and ask Maestro to write a document.</p>
        </CardContent>
      ) : artifacts === null ? (
        <CardContent className="flex flex-1 flex-col gap-2 overflow-auto px-3 py-3">
          <GeneratingArtifact label="Loading artifacts…" />
        </CardContent>
      ) : error ? (
        <CardContent className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-[13px] text-foreground">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { setArtifacts(null); void load(); }}>
            Retry
          </Button>
        </CardContent>
      ) : (
        <>
          <div className="shrink-0 border-b border-line px-3 py-2">
            <Tabs value={filter} onValueChange={(v) => setFilter(v as KindFilter)}>
              <TabsList className="h-8">
                <TabsTrigger value="all" className="px-2.5 text-xs">All</TabsTrigger>
                <TabsTrigger value="text" className="px-2.5 text-xs">Text</TabsTrigger>
                <TabsTrigger value="code" className="px-2.5 text-xs">Code</TabsTrigger>
                <TabsTrigger value="sheet" className="px-2.5 text-xs">Sheet</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <ScrollArea className="min-h-0 shrink-0" style={{ maxHeight: "38%" }}>
            <div className="flex flex-col gap-2 px-3 py-2">
              {creating && <GeneratingArtifact label="Creating document…" />}
              {filtered.length === 0 && !creating && (
                <p className="px-1 py-3 text-xs leading-relaxed text-muted">
                  {artifacts.length === 0
                    ? "No artifacts in this conversation yet. Ask Maestro to write a document, or start one below."
                    : `No ${filter} artifacts in this conversation.`}
                </p>
              )}
              {filtered.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => select(a)}
                  aria-pressed={selectedId === a.id}
                  className={`flex flex-col items-start gap-1 border px-3 py-2 text-left ${
                    selectedId === a.id ? "border-foreground bg-surface-2" : "border-line bg-surface hover:bg-surface-2"
                  }`}
                >
                  <span className="flex w-full items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{a.title}</span>
                    <Badge variant="outline" className="shrink-0">{KIND_LABEL[a.kind]}</Badge>
                  </span>
                  {a.kind === "code" && a.sourcePath && (
                    <span className="mono flex w-full items-center gap-1.5 truncate text-[11px] text-muted" title={a.sourcePath}>
                      <Icon name="file" size={10} className="text-faint" />
                      <span className="truncate">{a.sourcePath}</span>
                    </span>
                  )}
                  <span className="mono text-[10.5px] text-faint">
                    v{a.version} · {shortTime(a.updatedAt)}
                  </span>
                </button>
              ))}
            </div>
          </ScrollArea>

          <div className="flex min-h-0 flex-1 flex-col border-t border-line">
            {selected && draft ? (
              <>
                <div className="flex shrink-0 flex-col gap-2 px-3 py-2">
                  <Input
                    value={draft.title}
                    maxLength={200}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    aria-label="Document title"
                    className="h-9 text-[13px]"
                  />
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{KIND_LABEL[draft.kind]}</Badge>
                    <span className="mono text-[10.5px] text-faint">v{selected.version}</span>
                    {notice && <span className="ml-auto truncate text-[11px] text-muted">{notice}</span>}
                  </div>
                  <Input
                    value={draft.sourcePath}
                    maxLength={512}
                    onChange={(e) => setDraft({ ...draft, sourcePath: e.target.value })}
                    placeholder={draft.kind === "code" ? "Source path — e.g. app/page.tsx" : "Source path (optional)"}
                    aria-label="Source path"
                    className="mono h-8 text-[12px]"
                  />
                </div>
                <ScrollArea className="min-h-0 flex-1 px-3">
                  <Textarea
                    value={draft.content}
                    onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                    aria-label="Document content"
                    spellCheck={false}
                    className={`min-h-[220px] w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-relaxed shadow-none focus-visible:ring-0 ${
                      draft.kind === "code" || draft.kind === "sheet" ? "mono text-[12.5px]" : ""
                    }`}
                  />
                </ScrollArea>
                <div className="flex shrink-0 items-center gap-2 border-t border-line px-3 py-2">
                  <Button type="button" size="sm" onClick={save} disabled={!dirty || saving} className="h-8">
                    {saving ? "Saving…" : dirty ? "Save" : "Saved"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={remove} disabled={deleting} className="h-8">
                    Delete
                  </Button>
                  <span className="ml-auto text-[11px] text-faint">{draft.content.length.toLocaleString()} chars</span>
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
                <Icon name="file" size={18} className="text-faint" />
                <p className="text-[13px] text-foreground">Pick a document to edit</p>
                <p className="text-xs leading-relaxed text-muted">Or start a new one — it saves to this conversation.</p>
                <Button type="button" variant="outline" size="sm" onClick={createNew} disabled={creating}>
                  New document
                </Button>
                {notice && <p className="text-[11px] text-muted">{notice}</p>}
              </div>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
