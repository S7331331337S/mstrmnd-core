# Long-running agents on Vercel

How MSTRMND agents keep working past one request, using only Vercel-native pieces. Prices are Pro on-demand list rates as published on 2026-12-01; check the linked pages before budgeting.

## The pieces

| Need | Use | Key facts | Source |
|---|---|---|---|
| A run that lasts minutes to months, survives deploys and crashes | **Workflow** (`"use workflow"` / `"use step"`) | No max run duration, no max `sleep`; a sleeping or hook-waiting run uses no compute. 25,000 events and 10,000 steps per run (Node runtime). Every eve session on Vercel already runs as a workflow. | https://vercel.com/docs/workflow, https://vercel.com/docs/workflow/pricing |
| Wait for a human or another agent | Workflow **hooks** / `sleep` | Approval cards, Grok Bot replies, webhooks resume the run | https://useworkflow.dev |
| Fan-out, retries, back-pressure between services | **Queues** | Billed per API operation (4 KiB chunks); Hobby includes the first 1,000,000. Workflow uses Queues under the hood. | https://vercel.com/docs/queues, https://vercel.com/docs/queues/pricing |
| One long step (a big LLM call, a crawl) | **Functions on Fluid compute** | Max duration: Hobby 300s; Pro 800s GA, 1800s beta. Billed on active CPU, not I/O wait. | https://vercel.com/docs/functions/limitations, https://vercel.com/docs/fluid-compute |
| Run untrusted or generated code, shells, browsers | **Sandbox** (Firecracker microVM) | Session up to 45 min Hobby / 24 h Pro; persistent sandboxes resume so total lifetime is unbounded. $0.128 per active-CPU hour, $0.0212 per GB-hour memory (iad1). | https://vercel.com/docs/vercel-sandbox, https://vercel.com/docs/vercel-sandbox/pricing |
| An agent's own disk that outlives sandboxes ("the drive") | **Drives** | Persistent volume mounted into a sandbox; one read-write mount at a time, read-only snapshots and forks for sharing. Default size 1 TiB on paid Pro (1 GiB Hobby, 15 GB cap). $0.05/GB-month storage, $0.0015/GB reads, $0.004/GB writes (iad1). `@vercel/drives`, `vercel drives` CLI. | https://vercel.com/docs/drives, https://vercel.com/docs/drives/pricing |
| Schedules ("every weekday 8am") | **Cron Jobs** → start a workflow | Cron hits a route that calls `start()`; keep the cron handler tiny | https://vercel.com/docs/cron-jobs |
| User OAuth to third-party APIs/MCP | **Vercel Connect** | Per-user tokens held by Vercel, used from eve via `connect("uid")` | https://vercel.com/docs/connect |
| Small state, artifacts, plugin registry | **Blob (private)** | Already used for attachments and now for the plugin registry | https://vercel.com/docs/vercel-blob/private-storage |
| Short-lived caching between steps | **Runtime Cache** | Per-region, tag-invalidated | https://vercel.com/docs/runtime-cache |

## Recommended shape for MSTRMND

1. Chat turns stay on eve (already durable).
2. Anything that should keep going after the user leaves is a **Workflow**: plan → steps → `sleep`/hook → steps. Steps stay under 800s; split anything longer.
3. Code execution goes to **Sandbox**, with a per-bot **Drive** as its working directory so files survive between sessions.
4. **Cron** only wakes workflows; it never does the work.
5. Memory and audit live in Postgres (Neon) as today. New tables are DDL, so they need Steele's approval first.

## Cost notes

- Workflow: $0.02 per 1K events. A step costs about 3 events, a `sleep` 2, a run 3. A 20-step agent run with 5 sleeps ≈ 73 events ≈ **$0.0015**, plus function compute. Hobby includes 50,000 events/month.
- Sleeping is free. Polling loops are not: use `sleep` or hooks instead of busy waits.
- Sandbox: a 30 min, 4 vCPU build ≈ $0.11 (Vercel's own example). Stop sandboxes as soon as a step is done.
- Drives: you pay for used bytes, not the provisioned size. 10 GB ≈ $0.50/month.
- Set Spend Management alerts before turning on anything that loops.

## PoC: a run that outlives the function timeout

Cheap and reversible: one workflow file and one route, both off unless `MSTRMND_LONG_RUN_POC=1`, and the route returns 404 in production.

- `mstrmnd-os/workflows/long-run-poc.ts`: stamp → `sleep(N minutes)` → stamp, returns `elapsedSeconds` and `outlivedFunctionLimit`.
- `mstrmnd-os/app/api/poc/long-run/route.ts`: `POST {"minutes": 6}` returns `runId`; `GET ?runId=…` returns status and result.

On a preview with the flag set, start a 6-minute run (longer than the 300s default limit), then poll. Expected cost: about 8 events, well under a cent. To remove it, delete the two files and the env var.
