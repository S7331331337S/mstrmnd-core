# Plugins (MCP-first registry)

Status: behind a feature flag, off in production until approved. Route: `/plugins` in `mstrmnd-os`.

## What it does

| Direction | How | Where |
|---|---|---|
| Tools → Maestro | Each user connects remote MCP servers (catalog or custom URL). Enabled connections become tools in chat through an eve `defineDynamic` connection resolved per turn. | `agent/connections/plugins.ts` |
| Your agents → Maestro | Maestro is published as an MCP server at `/eve/v1/mcp` (`agent_start` / `agent_get` / `agent_update` / `agent_cancel`). Callers authenticate with a per-workspace **agent key** (`mmk_ak_…`, only a SHA-256 hash is stored). | `agent/channels/mcp.ts`, `lib/plugins/agent-keys.ts` |
| Maestro → Grok Bot | Maestro posts a task to a Grok Bot routine **webhook trigger**; the Bot posts its answer back to a per-job reply URL with a one-time reply token. | `lib/plugins/grok-bot.ts`, `agent/tools/grok_bot.ts`, `app/api/plugins/callback/grok-bot/…` |

Anything without a documented, public path is shown as **coming soon** with the reason. Nothing is faked.

## Catalog sources

| Entry | Path | Source |
|---|---|---|
| Grok Bot (inbound) | Custom connector, Streamable HTTP, static bearer header | https://docs.grok.com/grok-bot/mcp |
| Grok Bot (outbound) | Routine webhook trigger, Bearer key | https://docs.grok.com/grok-bot/routine-triggers |
| Meta Muse (inbound) | Muse Code `mcpServers` in settings / custom connector in the app | https://dev.meta.ai/docs/muse-code/extending, https://www.meta.com/help/artificial-intelligence/1687253048996149/ |
| Meta Muse (outbound) | **Coming soon**: no public API or webhook to send work to a Muse agent | (none documented) |
| Dots (ChatGPT) | **Coming soon** both ways. Custom MCP plugins need OAuth or no auth, not a static bearer; a dot is woken only by MCP Events from a subscribed plugin, no public Dots API | https://developers.openai.com/api/docs/guides/custom-mcp-server, https://developers.openai.com/plugins/build/mcp-events |
| Coding agents (Cursor, Claude Code, Codex…) | Any MCP client with a header → agent key | https://modelcontextprotocol.io/specification/2025-11-25/basic/transports |
| vgpu, Context7, DeepWiki, GitHub, Hugging Face, Stripe, Supabase | Remote MCP, none or bearer | links in `lib/plugins/catalog.ts` |
| Linear, Notion, Vercel | OAuth through **Vercel Connect**; enabled only when the connector UID is listed in `MSTRMND_CONNECT_CONNECTORS` | https://vercel.com/docs/connect |

## Storage and security

- **Registry**: private Vercel Blob (`plg/<sha256(workspaceId)>/registry.json`), disk under `MSTRMND_HOME` for local dev. No database tables, so no DDL.
- **Secrets**: AES-256-GCM, key `MSTRMND_PLUGINS_KEY` (32 bytes, base64; Sensitive env var). AAD binds ciphertext to `workspaceId:connectionId`, so a copied blob can't be replayed into another workspace. Rotation: move the old key to `MSTRMND_PLUGINS_KEY_PREVIOUS`. Without a key, token-auth connects are refused (no plaintext fallback).
- Tokens are decrypted only at tool-call time on the server and never sent back to the browser (`publicConnection` strips them; the UI shows a 4-char hint).
- **SSRF guard**: https only, no credentials in URLs, DNS resolved and private/loopback/link-local/CGNAT ranges refused. A connection is probed (`initialize` → `tools/list`) before it's saved.
- Approval defaults per tool (`always` for write-capable services such as GitHub, Stripe, Supabase, Linear; `never` for read-only docs). `grok_bot_send` always needs approval.
- BotID covers `POST /api/plugins` and `POST /api/plugins/keys`. The Grok Bot callback is public but requires the per-job reply token (hash compared in constant time) and caps the body at 70 KB.

## Env vars

| Var | Scope | Purpose |
|---|---|---|
| `MSTRMND_PLUGINS`, `NEXT_PUBLIC_MSTRMND_PLUGINS` | `1` turns the feature on (server and nav) | flag |
| `MSTRMND_PLUGINS_KEY` | Sensitive | credential encryption key |
| `MSTRMND_PLUGINS_KEY_PREVIOUS` | Sensitive, optional | key rotation |
| `BLOB_STORE_ID` | already used by attachments | registry storage |
| `MSTRMND_CONNECT_CONNECTORS` | optional, e.g. `oauth/linear,oauth/notion` | enables Connect OAuth entries |
| `MSTRMND_BOTS_PREVIEW` | optional | shows the MSTRMND bots design preview card |
| `MSTRMND_PUBLIC_URL` | optional | origin for Grok Bot reply URLs (falls back to `VERCEL_PROJECT_PRODUCTION_URL` in prod, `VERCEL_BRANCH_URL` on previews. Preview URLs sit behind Vercel Authentication, so a real Grok Bot can only post replies to production or a bypass-enabled preview) |
| `MSTRMND_DEV_FAKE_IP_DNS` | local dev only, ignored in production builds | lets the URL guard accept 198.18.0.0/15 from a fake-IP DNS proxy |

Generate a key without printing it: `openssl rand -base64 32 | vercel env add MSTRMND_PLUGINS_KEY production --sensitive`.

## Enablement checklist

Staged, not enabled by merging this doc: the flag stays off in production until
each step below is done deliberately. Live state before enablement: `/plugins`
redirects to sign-in (307) and `/eve/v1/mcp` returns 401 without an agent key.

1. **Set env vars in Vercel** (project serving `core.mstrmnd.dev`), for both
   **Production** and **Preview**:
   - `MSTRMND_PLUGINS=1`
   - `NEXT_PUBLIC_MSTRMND_PLUGINS=1`
   - `MSTRMND_PLUGINS_KEY` — Sensitive; 32 bytes, base64 (see "Env vars" above
     for a generate-without-printing command). Never commit the value; the
     placeholders in `.env.example` are not secrets.
2. **Redeploy** production (and let the branch preview rebuild) so the new env
   vars take effect — env changes do not apply to existing deployments.
3. **Sign in and open `/plugins`**; confirm the registry loads instead of
   redirecting / showing the feature as off.
4. **Create an agent key** in `/plugins` (per-workspace `mmk_ak_…` key; only its
   SHA-256 hash is stored). Copy it once into the client's secret store.
5. **Add the Cursor MCP entry** pointing at `/eve/v1/mcp` on the production
   origin, sending the agent key as the bearer/header credential the page
   shows; verify `tools/list` returns `agent_start` / `agent_get` /
   `agent_update` / `agent_cancel`.
6. **Smoke-test**: run one `agent_start` → `agent_get` round-trip from Cursor
   before announcing the surface.

### Rollback

Unset (or set to `0`) `MSTRMND_PLUGINS` and `NEXT_PUBLIC_MSTRMND_PLUGINS` in
Vercel and redeploy. That turns the feature off again without a code revert.
Leave `MSTRMND_PLUGINS_KEY` in place while any stored connection secrets exist,
so they remain decryptable when the flag is re-enabled; rotate via
`MSTRMND_PLUGINS_KEY_PREVIOUS` if the key itself is suspect.

## Core plugin SDK (`@mstrmnd/plugin`)

Separate from the `mstrmnd-os` registry above: this SDK extends the **core runtime** (`@mstrmnd/intelligence-core`) behind the HTTP host, MCP (stdio + HTTP), and ADK card. It does not depend on image packaging; plugins load from module specifiers at boot.

```ts
import * as z from "zod";
import { definePlugin, defineTool } from "@mstrmnd/plugin";

export default definePlugin({
  id: "weather",
  version: "1.0.0",
  tools: [
    defineTool({
      name: "now",
      description: "Current weather for a city.",
      effect: "read",
      input: { city: z.string().min(1) },
      network: ["api.weather.example"],
      credentials: ["WEATHER_TOKEN"],
      handler: async ({ city }, ctx) => {
        const res = await ctx.fetch(`https://api.weather.example/v1?q=${encodeURIComponent(city)}`, {
          headers: { authorization: `Bearer ${ctx.credential("WEATHER_TOKEN")}` },
        });
        return res.json();
      },
    }),
  ],
});
```

- **Effects:** third-party tools may declare `read` or `stage`. `stage` tools write only through `ctx.workspace.stageDraft` (draft → operator approval → publish). `run` and `approve` are reserved for the built-in `mstrmnd` core plugin.
- **Naming:** third-party tools are exposed as `<pluginId>_<tool>` (e.g. `weather_now`); core tools keep their existing names, so current MCP/HTTP clients are unchanged.
- **Context:** handlers get a narrow `PluginContext` (identity, context pack, memory search/get, workspace list/read/stageDraft, agent list, `fetch`, `credential`). Never the raw runtime.
- **Egress and secrets are deny-all.** A tool reaches a host or reads an env var only if it *declares* it and the operator *grants* it. `ctx.fetch` allows http(s) only and refuses redirects. Undeclared or ungranted use fails before the handler runs.
- **Approval:** `approve_write` is hidden on the HTTP host (publishing stays on the `X-MSTRMND-APPROVE` REST route) and exposed only on the operator's stdio MCP.
- **Trusted allowlist:** `MSTRMND_CORE_PLUGINS` can only select packages already listed in `TRUSTED_PLUGIN_PACKAGES` (empty by default). Adding a plugin is a reviewed code change, never an env edit; local paths and URL specifiers are always refused.
- **Fail closed:** a plugin that is not allowlisted, fails to import, or isn't created by `definePlugin()` stops host startup.

Surfaces: MCP `tools/list` / `tools/call`, `GET /v1/plugins` (descriptors + JSON Schema), `POST /v1/plugins/tools/<name>` (200 / 400 invalid input / 403 boundary-denied / 404 unknown / 422 tool error), and the ADK manifest/agent card.

| Variable | Notes |
|---|---|
| `MSTRMND_CORE_PLUGINS` | comma-separated npm package names, each of which must appear in `TRUSTED_PLUGIN_PACKAGES` (`packages/plugin/src/load.ts`); paths and `file:`/`data:`/`http(s):`/`node:` specifiers are refused |
| `MSTRMND_CORE_PLUGIN_NETWORK` | comma-separated hostnames granted to plugin tools (subdomains included) |
| `MSTRMND_CORE_PLUGIN_CREDENTIALS` | comma-separated env var names plugin tools may read |

These are deliberately distinct from `MSTRMND_PLUGINS*`, which belong to the `mstrmnd-os` registry.
