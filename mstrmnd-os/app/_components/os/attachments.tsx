"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_ROUTE,
  MAX_ATTACHMENTS_PER_MESSAGE,
  checkAttachment,
  formatBytes,
  remainingSlots,
  type AttachmentKind,
} from "@/lib/attachments";
import { Icon } from "./icons";
import { trackOs } from "./analytics";

/** A file sent with a message: the eve file part the composer builds. */
export interface SentFile {
  ref: string;
  mediaType: string;
  filename: string;
  size: number;
}

export interface PendingAttachment {
  id: string;
  name: string;
  size: number;
  mediaType: string;
  kind: AttachmentKind;
  previewUrl?: string;
  status: "uploading" | "ready" | "error";
  ref?: string;
  error?: string;
}

export type Uploader = (file: File) => Promise<SentFile>;

export const uploadAttachment: Uploader = async (file) => {
  const body = new FormData();
  body.append("file", file, file.name);
  const res = await fetch(ATTACHMENT_ROUTE, { method: "POST", body });
  const data = (await res.json().catch(() => ({}))) as Partial<SentFile> & { error?: string };
  if (!res.ok || !data.ref) throw new Error(data.error || `Upload failed (${res.status}).`);
  return { ref: data.ref, mediaType: data.mediaType!, filename: data.filename ?? file.name, size: data.size ?? file.size };
};

/**
 * Composer attachment state: validate, upload immediately (so send is
 * instant), preview images locally, and report per-file errors.
 */
export function useAttachments(upload: Uploader = uploadAttachment) {
  const [items, setItems] = useState<PendingAttachment[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(
    () => () => {
      for (const i of itemsRef.current) if (i.previewUrl) URL.revokeObjectURL(i.previewUrl);
    },
    [],
  );

  const add = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const room = remainingSlots(itemsRef.current.length);
      const errors: string[] = [];
      if (list.length > room) errors.push(`Up to ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`);
      const next: Array<{ item: PendingAttachment; file: File }> = [];
      for (const file of list.slice(0, room)) {
        const check = checkAttachment(file);
        if (!check.ok) {
          errors.push(check.error);
          trackOs("attachment_error", { reason: "validation" });
          continue;
        }
        next.push({
          file,
          item: {
            id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            size: file.size,
            mediaType: check.mediaType,
            kind: check.kind,
            previewUrl: check.kind === "image" ? URL.createObjectURL(file) : undefined,
            status: "uploading",
          },
        });
      }
      setNotice(errors.length ? errors.join(" ") : null);
      if (next.length === 0) return;
      setItems((cur) => [...cur, ...next.map((n) => n.item)]);
      for (const { item, file } of next) {
        trackOs("attachment_add", { kind: item.kind });
        upload(file).then(
          (sent) =>
            setItems((cur) =>
              cur.map((i) => (i.id === item.id ? { ...i, status: "ready", ref: sent.ref, mediaType: sent.mediaType, name: sent.filename } : i)),
            ),
          (err: unknown) => {
            trackOs("attachment_error", { reason: "upload" });
            setItems((cur) =>
              cur.map((i) => (i.id === item.id ? { ...i, status: "error", error: err instanceof Error ? err.message : "Upload failed." } : i)),
            );
          },
        );
      }
    },
    [upload],
  );

  const remove = useCallback((id: string) => {
    setItems((cur) => {
      const gone = cur.find((i) => i.id === id);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      return cur.filter((i) => i.id !== id);
    });
  }, []);

  /** Ready files as eve file parts; clears the tray (keeps previews alive for the sent bubble). */
  const take = useCallback((): SentFile[] => {
    const ready = itemsRef.current.filter((i) => i.status === "ready" && i.ref);
    setItems([]);
    setNotice(null);
    return ready.map((i) => ({ ref: i.ref!, mediaType: i.mediaType, filename: i.name, size: i.size }));
  }, []);

  const uploading = items.some((i) => i.status === "uploading");
  const ready = items.filter((i) => i.status === "ready").length;
  return { items, add, remove, take, uploading, ready, notice, setNotice };
}

export type AttachmentsState = ReturnType<typeof useAttachments>;

export function AttachButton({ onFiles, disabled }: { onFiles: (f: FileList) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled}
        className="grid h-9 w-9 place-items-center border border-line text-muted transition-colors hover:border-line-strong hover:text-foreground disabled:opacity-40"
        aria-label="Attach files"
        title="Attach images, PDFs, or text/CSV/Markdown files"
      >
        <Icon name="paperclip" size={15} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

export function AttachmentTray({ state }: { state: AttachmentsState }) {
  if (state.items.length === 0 && !state.notice) return null;
  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
      {state.items.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Attachments">
          {state.items.map((a) => (
            <li
              key={a.id}
              data-attachment={a.status}
              className={`pop group relative flex h-14 max-w-[240px] items-center gap-2.5 border bg-surface-2 pr-8 ${
                a.status === "error" ? "border-foreground/60" : "border-line-strong"
              }`}
            >
              {a.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.previewUrl} alt="" className="h-full w-14 shrink-0 border-r border-line object-cover" />
              ) : (
                <span className="grid h-full w-12 shrink-0 place-items-center border-r border-line text-muted-strong">
                  <Icon name={a.kind === "image" ? "image" : a.kind === "pdf" ? "file" : "list"} size={16} />
                </span>
              )}
              <span className="flex min-w-0 flex-col pr-1">
                <span className="truncate text-[12.5px] text-foreground" title={a.name}>
                  {a.name}
                </span>
                <span className="mono truncate text-[10px] text-faint">
                  {a.status === "uploading" ? (
                    <span className="pulse">Uploading…</span>
                  ) : a.status === "error" ? (
                    <span className="text-foreground">{a.error}</span>
                  ) : (
                    `${a.kind === "pdf" ? "PDF" : a.kind === "image" ? "Image" : "Text"} · ${formatBytes(a.size)}`
                  )}
                </span>
              </span>
              <button
                type="button"
                onClick={() => state.remove(a.id)}
                className="absolute right-1 top-1 grid h-6 w-6 place-items-center text-faint hover:text-foreground"
                aria-label={`Remove ${a.name}`}
              >
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.notice && (
        <p role="status" className="flex items-start gap-2 text-[12px] text-muted">
          <Icon name="x" size={12} className="mt-0.5 shrink-0" />
          {state.notice}
        </p>
      )}
    </div>
  );
}
