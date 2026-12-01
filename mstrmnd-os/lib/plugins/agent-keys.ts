import type { SessionUser } from "../session";
import { hashToken, randomToken, safeEqualHex } from "./crypto";
import { deleteKeyIndex, newId, readKeyIndex, updateRegistry, writeKeyIndex, type AgentKey } from "./store";

/**
 * Agent keys: per-user bearer credentials an outside agent (Grok Bot, Muse
 * Code, Claude Code, Cursor…) sends to MSTRMND's MCP channel. Format
 * `mmk_<keyId>_<secret>`. Only a SHA-256 of the whole key is stored; the
 * plaintext is shown once at creation.
 */

const PREFIX = "mmk_";
const MAX_KEYS = 10;

export function parseAgentKey(token: string | null | undefined): { keyId: string } | null {
  if (!token || !token.startsWith(PREFIX) || token.length > 200) return null;
  const m = /^mmk_(ak_[a-f0-9]{20})_[A-Za-z0-9_-]{32,}$/.exec(token);
  return m ? { keyId: m[1]! } : null;
}

export async function createAgentKey(
  session: SessionUser,
  label: string,
  client: string,
): Promise<{ key: AgentKey; token: string }> {
  const id = newId("ak");
  const token = `${PREFIX}${id}_${randomToken(32)}`;
  const key: AgentKey = {
    id,
    label: label.trim().slice(0, 60) || "Agent key",
    client: client.trim().slice(0, 40) || "custom",
    hint: token.slice(-4),
    createdAt: new Date().toISOString(),
  };
  await updateRegistry(session.workspaceId, (reg) => {
    if (reg.agentKeys.length >= MAX_KEYS) throw new Error(`You can have up to ${MAX_KEYS} agent keys. Revoke one first.`);
    reg.agentKeys.push(key);
  });
  await writeKeyIndex(id, {
    workspaceId: session.workspaceId,
    userId: session.userId,
    email: session.email,
    name: session.name,
    hash: hashToken(token),
  });
  return { key, token };
}

export async function revokeAgentKey(session: SessionUser, keyId: string): Promise<boolean> {
  let found = false;
  await updateRegistry(session.workspaceId, (reg) => {
    const before = reg.agentKeys.length;
    reg.agentKeys = reg.agentKeys.filter((k) => k.id !== keyId);
    found = reg.agentKeys.length !== before;
  });
  if (found) await deleteKeyIndex(keyId);
  return found;
}

/** Resolve the user behind an agent key, or null. Constant-time hash compare. */
export async function verifyAgentKey(token: string | null | undefined) {
  const parsed = parseAgentKey(token);
  if (!parsed || !token) return null;
  const idx = await readKeyIndex(parsed.keyId).catch(() => null);
  if (!idx || !safeEqualHex(idx.hash, hashToken(token))) return null;
  return { ...idx, keyId: parsed.keyId };
}
