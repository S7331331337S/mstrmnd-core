import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * SSRF guard for user-supplied MCP / webhook URLs. HTTPS only, no
 * credentials in the URL, and the host must resolve to public addresses only.
 * (Runs at connect time and before every probe; eve reconnects on each model
 * call, so a host that later re-points to a private address is re-checked on
 * the next probe/refresh.)
 */

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

const BLOCKED_HOSTS = /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/i;

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v === "::" || v === "::1") return true;
  if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}

export function checkUrlShape(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "That isn't a valid URL." };
  }
  if (url.protocol !== "https:") return { ok: false, error: "Use an https:// URL." };
  if (url.username || url.password) return { ok: false, error: "Don't put credentials in the URL; use the token field." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTS.test(host)) return { ok: false, error: "Private or local hosts aren't allowed." };
  if (isIP(host) && isPrivateAddress(host)) return { ok: false, error: "Private or local addresses aren't allowed." };
  if (raw.length > 2048) return { ok: false, error: "URL is too long." };
  return { ok: true, url };
}

export async function checkPublicUrl(raw: string): Promise<UrlCheck> {
  const shape = checkUrlShape(raw);
  if (!shape.ok) return shape;
  const host = shape.url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return shape;
  try {
    const addrs = await lookup(host, { all: true });
    if (addrs.length === 0) return { ok: false, error: "That host doesn't resolve." };
    // Local dev behind a fake-IP DNS proxy (198.18.0.0/15) can opt out of
    // that one range; never in production builds.
    const fakeIpOk = process.env.NODE_ENV !== "production" && process.env.MSTRMND_DEV_FAKE_IP_DNS === "1";
    const isFakeIp = (ip: string) => /^198\.1[89]\./.test(ip);
    if (addrs.some((a) => isPrivateAddress(a.address) && !(fakeIpOk && isFakeIp(a.address)))) {
      return { ok: false, error: "That host resolves to a private address." };
    }
  } catch {
    return { ok: false, error: "That host doesn't resolve." };
  }
  return shape;
}
