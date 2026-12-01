# Grok Bot: connect or emulate

Two paths. Path A ships in the Plugins PR. Path B is a design with an MVP; it needs new tables, so it waits for approval.

## A. Connect existing Grok Bots (real, documented paths only)

| Direction | What exists | How MSTRMND uses it | Source |
|---|---|---|---|
| Grok Bot → MSTRMND | Grok Bot supports remote MCP servers as **custom connectors** over Streamable HTTP, with OAuth 2.1 or static bearer tokens / custom headers | The user creates an agent key on `/plugins`, then in Grok Bot adds a custom connector with the MSTRMND MCP URL (`/eve/v1/mcp`) and `Authorization: Bearer <key>`. The Bot gets `agent_start` / `agent_get` / `agent_update` / `agent_cancel` and can hand Maestro durable tasks. | https://docs.grok.com/grok-bot/mcp |
| MSTRMND → Grok Bot | A routine can have a **webhook trigger**: POST to the routine URL with its Bearer key to start a run. It is fire-and-forget: the response does not carry the Bot's answer. Rate limits apply per routine and per account (see the docs page). | The user pastes the routine URL and key (encrypted at rest). Maestro's `grok_bot_send` tool (always needs approval) posts `{job_id, message, caller, reply_url, reply_token}`. The routine prompt (copyable on `/plugins`) tells the Bot to POST its answer to `reply_url` with the token; `grok_bot_check` reads it back. | https://docs.grok.com/grok-bot/routine-triggers |

What does **not** exist publicly: an API to list a user's Bots, read their memory, or chat with a Bot synchronously; and Grok Bot does not yet support MCP subscriptions or events (listed as planned post-beta on the MCP page). MSTRMND doesn't pretend otherwise. The webhook + reply-URL loop is the only outbound path.

Tested locally: webhook gets the decrypted routine key, a wrong reply token gets 401, the right one gets 200, and the job flips to `replied`. A real Bot can't post back to a preview URL behind Vercel Authentication; test end-to-end on production after approval.

## B. Emulate: MSTRMND bots

A bot is a persona plus memory plus tools plus a schedule, running as durable workflows on Vercel.

```mermaid
flowchart LR
  U[User / chat] -->|create, talk| B[Bot definition<br/>persona, tools, schedule]
  CR[Vercel Cron] -->|wake| WF
  HK[Webhook / Grok Bot reply / approval] -->|resume hook| WF
  B --> WF[Workflow run<br/>use workflow + steps]
  WF -->|step: think| EVE[eve agent turn<br/>model via AI Gateway]
  EVE -->|tools| MCP[Plugins registry<br/>per-user MCP + Connect OAuth]
  EVE -->|run code| SB[Vercel Sandbox]
  SB --- DR[(Vercel Drive<br/>bot's own disk)]
  WF -->|read/write| MEM[(Neon Postgres<br/>bot memory + runs)]
  WF -->|handoff: start child run| WF2[Another bot's workflow]
  WF -->|sleep / wait for hook| WF
  WF -->|results| U
```

| Piece | Vercel / stack piece |
|---|---|
| Persona | Row per bot: name, instructions, model, allowed plugin connection ids, approval policy |
| Persistent memory | Neon Postgres: `bot_memories` (fact, source, embedding optional), `bot_runs` (status, transcript pointer). **DDL — needs Steele's yes.** |
| Routines | Vercel Cron → route → `start(botRoutine, [botId])`; or a long-lived workflow that `sleep`s until the next slot |
| Tools | The Plugins registry (this PR) via `defineDynamic` connections |
| Durable runs | Workflow; one run per task, hooks for approvals and external replies |
| Code | Sandbox with a per-bot Drive mounted as the working directory |
| Multi-bot handoff | A bot's step starts another bot's workflow and waits on a hook for the result; Grok Bots join the same way through path A |

### MVP (one sprint)

1. `bots` and `bot_memories` tables (one migration, approval required).
2. Create/edit bot on `/plugins` → Bots tab: persona, model, pick connected plugins.
3. "Run now" and one daily schedule (Cron → workflow).
4. Memory: bot can `remember` / `recall` (text only, no embeddings).
5. Approvals reuse the existing approval cards. No Sandbox or Drive in the MVP.

Not in the MVP: Sandbox/Drive, handoff between bots, embeddings.

### Rough cost per active bot per month (Pro list rates)

| Item | Assumption | Cost |
|---|---|---|
| Workflow events | 2 routine runs/day × ~80 events | ~$0.10 |
| Functions (Fluid, active CPU) | mostly waiting on the model | < $0.50 |
| Model tokens (AI Gateway) | dominant cost; depends on model and length | $1–$20 |
| Neon storage | a few MB of memory rows | ~$0 within plan |
| Sandbox (later) | 10 × 5 min sessions | ~$0.10 |
| Drive (later) | 1 GB used | ~$0.05 |

Model usage dominates. The infrastructure is cents per bot.

## Recommendation

Ship **A now**: it's real, cheap, and lets people who already have Grok Bots use them with Maestro both ways. Build **B as the MSTRMND-native product** after approving the two tables. It's where memory, schedules and handoff live, and Grok Bots plug into it as one more agent rather than a dependency. The `/plugins` page already shows a flagged "MSTRMND bots" design-preview card (UI only, no storage).
