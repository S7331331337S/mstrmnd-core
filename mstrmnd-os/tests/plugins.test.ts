import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, hashToken, safeEqualHex } from "../lib/plugins/crypto";
import { checkUrlShape, isPrivateAddress } from "../lib/plugins/url-guard";
import { parseAgentKey } from "../lib/plugins/agent-keys";
import { AGENTS, TOOLS } from "../lib/plugins/catalog";
import { pluginsEnabled, attachedConnectors } from "../lib/plugins/flag";
import { publicConnection, type Connection } from "../lib/plugins/store";

const KEY = Buffer.alloc(32, 7).toString("base64");
const OTHER = Buffer.alloc(32, 9).toString("base64");

test("credential round-trips with AES-GCM and is bound to its workspace", () => {
  const env = { MSTRMND_PLUGINS_KEY: KEY };
  const ct = encryptSecret("ghp_secret", "ws_a:plg_1", env);
  assert.ok(!ct.includes("ghp_secret"));
  assert.equal(decryptSecret(ct, "ws_a:plg_1", env), "ghp_secret");
  assert.throws(() => decryptSecret(ct, "ws_b:plg_1", env));
});

test("rotation: the previous key still decrypts", () => {
  const ct = encryptSecret("tok", "aad", { MSTRMND_PLUGINS_KEY: OTHER });
  assert.equal(decryptSecret(ct, "aad", { MSTRMND_PLUGINS_KEY: KEY, MSTRMND_PLUGINS_KEY_PREVIOUS: OTHER }), "tok");
  assert.throws(() => decryptSecret(ct, "aad", { MSTRMND_PLUGINS_KEY: KEY }));
});

test("encrypting without a key fails closed", () => {
  assert.throws(() => encryptSecret("x", "aad", {}));
});

test("URL guard: https only, no private hosts or inline credentials", () => {
  assert.equal(checkUrlShape("https://mcp.linear.app/mcp").ok, true);
  for (const bad of ["http://example.com/mcp", "https://localhost/mcp", "https://10.0.0.5/mcp", "https://[::1]/mcp", "https://u:p@example.com", "https://169.254.169.254/latest", "notaurl"]) {
    assert.equal(checkUrlShape(bad).ok, false, bad);
  }
  assert.equal(isPrivateAddress("192.168.1.1"), true);
  assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
});

test("agent keys parse only in the expected format; hashes compare in constant time", () => {
  const token = `mmk_ak_${"a".repeat(20)}_${"B".repeat(43)}`;
  assert.deepEqual(parseAgentKey(token), { keyId: `ak_${"a".repeat(20)}` });
  assert.equal(parseAgentKey("Bearer xyz"), null);
  assert.equal(parseAgentKey(`mmk_ak_../../x_${"B".repeat(43)}`), null);
  assert.equal(safeEqualHex(hashToken(token), hashToken(token)), true);
  assert.equal(safeEqualHex(hashToken(token), hashToken("other")), false);
});

test("catalog: every tool is an https MCP endpoint; unavailable agent paths say why", () => {
  for (const t of TOOLS) {
    assert.equal(checkUrlShape(t.url).ok, true, t.id);
    if (t.auth.includes("connect")) assert.ok(t.connector, t.id);
  }
  for (const a of AGENTS) for (const d of a.directions) if (!d.available) assert.ok(d.blocker, `${a.id} ${d.direction}`);
  assert.ok(AGENTS.some((a) => a.id === "grok-bot"));
  assert.ok(AGENTS.some((a) => a.id === "muse"));
  assert.ok(AGENTS.some((a) => a.id === "dots"));
});

test("flag is off by default", () => {
  assert.equal(pluginsEnabled({}), false);
  assert.equal(pluginsEnabled({ MSTRMND_PLUGINS: "1" }), true);
  assert.deepEqual([...attachedConnectors({ MSTRMND_CONNECT_CONNECTORS: "oauth/linear, oauth/notion" })], ["oauth/linear", "oauth/notion"]);
});

test("public view never leaks ciphertext or hashes", () => {
  const c: Connection = {
    id: "plg_1", catalogId: "github", kind: "mcp", name: "GitHub", url: "https://api.githubcopilot.com/mcp/",
    auth: "bearer", secret: "v1.x.y.z.w", secretHint: "abcd", replySecretHash: "ff", approval: "always",
    enabled: true, status: "ok", tools: [], createdAt: "2026-12-01T00:00:00Z",
  };
  const pub = publicConnection(c) as Record<string, unknown>;
  assert.equal(pub.secret, undefined);
  assert.equal(pub.replySecretHash, undefined);
  assert.equal(pub.hasSecret, true);
});
