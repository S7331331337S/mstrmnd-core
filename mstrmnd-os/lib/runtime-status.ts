import { hasDatabase } from "./db";
import { storageBackend } from "./attachment-store";

/**
 * Live runtime / infrastructure facts, read from this server runtime on the
 * request. These are the shippable runtime surfaces' live config:
 * sandboxes (provider, network policy, base image), storage backends
 * (drives), and the database. Daemons, the TUI, and media images have no
 * live state to read yet — the workspace labels them not-yet-live with
 * their unblocker instead of inventing one.
 *
 * Note: eve reads the MSTRMND_SANDBOX_* variables at build time, so the
 * values shown here are this deployment's build-time config, not a
 * per-request override. That is the honest label on the page.
 */
export interface RuntimeStatus {
  /** MSTRMND_SANDBOX: auto | vercel | docker | justbash (default auto). */
  sandboxProvider: string;
  /** MSTRMND_SANDBOX_NETWORK: deny-all (default) | allow-all. */
  sandboxNetwork: "deny-all" | "allow-all";
  /** MSTRMND_SANDBOX_IMAGE base image for the docker backend, if set. */
  sandboxImage: string | null;
  /** A Postgres DATABASE_URL is configured (Third-Mind backend). */
  database: boolean;
  /** Chat attachment storage backend. */
  attachmentsBackend: "blob" | "disk" | "none";
  /** A Blob store is connected to this project. */
  blobConfigured: boolean;
}

export function getRuntimeStatus(
  env: Record<string, string | undefined> = process.env,
): RuntimeStatus {
  const providerRaw = (env.MSTRMND_SANDBOX ?? "auto").trim().toLowerCase();
  const known = ["auto", "vercel", "docker", "justbash"];
  return {
    sandboxProvider: known.includes(providerRaw) ? providerRaw : `unknown (${providerRaw || "unset"})`,
    sandboxNetwork: env.MSTRMND_SANDBOX_NETWORK === "allow-all" ? "allow-all" : "deny-all",
    sandboxImage: env.MSTRMND_SANDBOX_IMAGE?.trim() || null,
    database: hasDatabase(),
    attachmentsBackend: storageBackend(env),
    blobConfigured: Boolean(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID),
  };
}
