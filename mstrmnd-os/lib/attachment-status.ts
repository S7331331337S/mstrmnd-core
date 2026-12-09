import { storageBackend } from "./attachment-store";

/**
 * Attachment storage diagnostic (salvage priority #5). Core already has the
 * upload route + Blob store; the store was connected to zero projects, so
 * uploads 503. This helper reports the live wiring state so the dashboard
 * can show it instead of guessing — it does not fix the wiring itself.
 * The fix is a human step in the Vercel dashboard, named in `fix`.
 * No secret values are ever returned here.
 */

export interface AttachmentStatus {
  /** Which backend uploads would use right now. */
  backend: "blob" | "disk" | "none";
  /** True when a Vercel Blob store is connected to this project. */
  blobConfigured: boolean;
  /** Human step to take when `backend` is "none"; null otherwise. */
  fix: string | null;
}

export function getAttachmentStatus(
  env: Record<string, string | undefined> = process.env,
): AttachmentStatus {
  const backend = storageBackend(env);
  return {
    backend,
    blobConfigured: backend === "blob",
    fix:
      backend === "none"
        ? "Connect the Blob store to the mstrmnd-core project in the Vercel dashboard (Storage → Connect to Project)."
        : null,
  };
}
