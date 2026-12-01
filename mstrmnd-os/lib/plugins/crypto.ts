import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Credential encryption at rest (AES-256-GCM).
 *
 * Vercel KMS only signs (no encrypt/decrypt), so the data key is a 32-byte
 * value in a *Sensitive* Vercel env var, `MSTRMND_PLUGINS_KEY` (base64 or
 * hex). Ciphertexts carry a key id so the key can be rotated:
 * `MSTRMND_PLUGINS_KEY_PREVIOUS` still decrypts while records are rewritten.
 *
 * Format: `v1.<kid>.<iv b64url>.<tag b64url>.<ciphertext b64url>` with the
 * owning workspace bound in as AAD, so a ciphertext copied into another
 * workspace's record fails to decrypt.
 */

type Env = Record<string, string | undefined>;

function parseKey(raw: string | undefined): Buffer | null {
  const v = raw?.trim();
  if (!v) return null;
  const buf = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  return buf.length === 32 ? buf : null;
}

function kidOf(key: Buffer): string {
  return createHash("sha256").update(key).digest("base64url").slice(0, 8);
}

export function encryptionAvailable(env: Env = process.env): boolean {
  return parseKey(env.MSTRMND_PLUGINS_KEY) !== null;
}

export class PluginKeyMissingError extends Error {
  constructor() {
    super("Credential storage is not configured (MSTRMND_PLUGINS_KEY).");
  }
}

export function encryptSecret(plaintext: string, aad: string, env: Env = process.env): string {
  const key = parseKey(env.MSTRMND_PLUGINS_KEY);
  if (!key) throw new PluginKeyMissingError();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", kidOf(key), iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(blob: string, aad: string, env: Env = process.env): string {
  const [v, kid, ivB, tagB, ctB] = blob.split(".");
  if (v !== "v1" || !kid || !ivB || !tagB || ctB === undefined) throw new Error("Unrecognized ciphertext.");
  const keys = [parseKey(env.MSTRMND_PLUGINS_KEY), parseKey(env.MSTRMND_PLUGINS_KEY_PREVIOUS)].filter(
    (k): k is Buffer => k !== null,
  );
  const key = keys.find((k) => kidOf(k) === kid);
  if (!key) throw new PluginKeyMissingError();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB, "base64url"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tagB, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB, "base64url")), decipher.final()]).toString("utf8");
}

/** SHA-256 for agent keys / reply secrets (stored hashed, compared in constant time). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
