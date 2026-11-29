# Vercel-native features (mstrmnd-os)

Added on `redesign/reimagine-ui` (PR #97). Nothing here needs a new secret or
env var; `AI_GATEWAY_API_KEY` is intentionally absent (Gateway runs on OIDC).

## 1. `os-redesign` feature flag (Flags SDK)

- Definition: `mstrmnd-os/lib/flags.ts`; pure decision logic in
  `lib/ui-flag-decision.ts` (unit tested in `tests/ui-flag.test.ts`).
- Discovery endpoint: `/.well-known/vercel/flags` (returns 401 unless the request
  carries a Vercel-signed toolbar token; flags@4.5 verifies these without
  `FLAGS_SECRET`).
- Values are emitted with `<FlagValues>` so they show in the Vercel Toolbar
  and get attached to Analytics/Speed Insights.

| Environment | Default | How to change |
|---|---|---|
| Production | **redesign** since 2026-11-29 (`MSTRMND_UI_REDESIGN=1`, approved by Steele) | Roll back by removing `MSTRMND_UI_REDESIGN` from the Production env and redeploying, or use a per-browser Toolbar override (team members). The `mstrmnd-ui` cookie and the ⌘K switch are ignored/hidden in prod. |
| Preview / dev | **redesign** | ⌘K → "Switch to classic UI", or "Try the new UI →" in the classic footer (cookie `mstrmnd-ui`), or Toolbar → Flags, or `MSTRMND_UI_REDESIGN=0`. |

The classic UI is the pre-redesign `main` UI, kept verbatim under
`app/_components/classic/` so prod behaviour doesn't change until the flag flips.

## 2. Web Analytics + Speed Insights

`<Analytics />` and `<SpeedInsights />` are mounted in `app/layout.tsx`.
Both are already enabled on the `mstrmnd-core` project.

Custom events (`app/_components/os/analytics.ts`, no PII, no message text):

| Event | Props |
|---|---|
| `chat_send` | `turn` |
| `approval_decision` | `decision` (option id), `tool` |
| `new_chat` | `source` (shortcut, header, sidebar, cmdk, chat-header) |
| `session_switch` | `source` |
| `command_palette_open` | `source` |
| `theme_change` | `theme` |
| `ui_switch` | `to` |

Custom events are recorded on Pro/Enterprise teams only.

## 3. BotID (bot protection, in code)

- `instrumentation-client.ts` registers protected routes:
  `POST /api/auth/signin`, `POST /api/auth/signup`, `POST /api/third-mind`.
- Each route calls `blockBots(req)` (`lib/bot-guard.ts`) → 403 for unverified
  bots, fails open on BotID errors.
- Native clients (`x-mstrmnd-client: board|alliance`) can't run the browser
  challenge, so they skip BotID; Firewall rate limits cover them.
- `next.config.ts` wraps with `withBotId`; the BotID script prefix is public in
  `lib/proxy-paths.ts`.
- Basic mode is free. Deep Analysis is a paid add-on and is **not** enabled.

## 4. AI Gateway telemetry in the Activity panel

The Activity panel shows the model that actually served the last run, a
**Fallback** badge when it differs from `MSTRMND_MODEL`, the fallback chain
(`MSTRMND_MODEL_FALLBACKS`), and the run count, tokens in/out and cost from
eve's `runs()` / `usage()` selectors. No extra API calls.

## 5. Small extras

- `app/opengraph-image.tsx` is the social preview card (public path so unfurlers can fetch it);
  `metadataBase` is core.mstrmnd.dev in prod and the branch URL on previews.
- Baseline security headers: `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`. No CSP yet (eve, BotID and the Toolbar would need to be
  enumerated first).

## Recommended Firewall rules (NOT applied — Steele publishes)

Stage these in **log** mode, watch traffic for a few days, then switch the
action to `rate_limit` (429). The CLI stages drafts; nothing goes live until
`vercel firewall publish`.

```bash
vercel link --project mstrmnd-core --scope mstrmndlabs

vercel firewall rules add "Rate limit sign-in" \
  --condition '{"type":"path","op":"eq","value":"/api/auth/signin"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit --rate-limit-window 60 --rate-limit-requests 10 \
  --rate-limit-keys ip --rate-limit-action log --yes

vercel firewall rules add "Rate limit sign-up" \
  --condition '{"type":"path","op":"eq","value":"/api/auth/signup"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit --rate-limit-window 3600 --rate-limit-requests 5 \
  --rate-limit-keys ip --rate-limit-action log --yes

vercel firewall rules add "Rate limit agent turns" \
  --condition '{"type":"path","op":"pre","value":"/eve/v1"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit --rate-limit-window 60 --rate-limit-requests 60 \
  --rate-limit-keys ip --rate-limit-action log --yes

vercel firewall diff        # review
vercel firewall publish --yes   # Steele only
```
