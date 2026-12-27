# Portability — the exit plan

MSTRMND OS runs on Vercel today. This document is the standing answer to "what
would it take to leave?" — a named ledger of every platform coupling, the
adapter that replaces it, and the command that proves the replacement works.

The rule behind it is already in [`AGENTS.md`](../AGENTS.md): **adapters at the
edge**. It applies to hosting exactly as it applies to model providers and to
Obsidian. A host is an execution resource. The alliance, its memory, and its
coordination are what persist.

> Day-to-day agent alignment and backlog: [`MASTER.md`](./MASTER.md).
> Doctrine vs. runtime: [`runtime-boundaries.md`](./runtime-boundaries.md).

---

## The ledger

| Coupling | Where it lives | Replacement | Selected by |
|---|---|---|---|
| Agent framework | `eve` (Apache-2.0), `mstrmnd-os/agent/**` | None needed — `eve build` emits a self-contained Nitro server at `.output/server/index.mjs` | build target |
| Host runtime | Next.js 16.5.1 (`mstrmnd-os/app/**`) | `output: "standalone"` → `.next/standalone/server.js` in a container | `MSTRMND_STANDALONE` (auto: on unless `VERCEL` is set) |
| Durable execution | Workflow SDK, `mstrmnd-os/workflows/**` | eve's file-backed local world (`.eve/.workflow-data`) on a mounted volume, or a Workflow world package | `MSTRMND_WORKFLOW_WORLD` (build time) |
| Code execution | approval-gated `execute_code` | Docker / just-bash backends behind `agent/sandbox.ts` | `MSTRMND_SANDBOX` |
| Model access | `agent/lib/model.ts` | Self-operated OpenAI-compatible gateway (LiteLLM, Portkey, vLLM, Ollama), or a direct provider SDK | `MSTRMND_MODEL_BASE_URL` / `MSTRMND_PROVIDER` |
| Core / MCP model access | `packages/intelligence-core/src/model-provider.ts` (`ai`, Vercel AI Gateway when `MSTRMND_MODEL_PROVIDER=gateway`) | `openai` / `openai-compatible` (self-hosted Chat Completions via `MSTRMND_MODEL_BASE_URL` and a key), or `echo` in tests. Domain code talks only to `ModelProvider`. | `MSTRMND_MODEL_PROVIDER` |
| Agent learning | `agent/lib/alliance*.ts`, `workflows/council-steps.ts`, approval-gated eve tools | Existing Postgres/file Third-Mind plus local Workflow world on persistent volume; no new vendor dependency | Existing database/model/world settings |
| Data | `mstrmnd-os/lib/db.ts` | Already portable — any Postgres via `DATABASE_URL` | connection string |
| Auth | `lib/session.ts` (JWT via `jose`), `agent/channels/eve.ts` | Already portable — no platform identity provider; `AUTH_SECRET` is ours | — |
| Mobile client | `mstrmnd-alliance` | Points at a configurable base URL, never a baked-in domain | `EXPO_PUBLIC_MSTRMND_API_URL` |
| WebGPU docs MCP | `mstrmnd-os/agent/lib/vgpu-mcp.ts` | Local modern MCP HTTP (`npx vgpu mcp` behind HTTP, or another URL) | `MSTRMND_VGPU_MCP_URL` |
| Board client | `apps/board` | Signs in to OS; streams `/api/board/complete`; no vendor SDK | `EXPO_PUBLIC_MSTRMND_API_URL` |
| Board budget / audit | `mstrmnd-os/lib/board-*.ts` | File ledger under `MSTRMND_HOME`; needs a mounted volume off-laptop | `MSTRMND_HOME` |
| Intelligence host | `apps/host` (`@mstrmnd/host`) | Same Node process on Cloud Run / VPS / Compose — API + MCP HTTP + ADK + Hermes CLI | `MSTRMND_HOST_MODE` / `PORT` |
| Core image | `infrastructure/Dockerfile.core` | Build once, run anywhere: multi-arch (`linux/amd64` + `linux/arm64`) GHCR tag or local `mstrmnd-core` | `MSTRMND_CORE_IMAGE` (compose) / Cloud Run |
| Vercel deploy/test | `apps/stack-tools` (`@vercel/sdk` + `vercel` CLI) | Compose/Cloud Run/VPS path stays the core image; SDK is probe-only | `VERCEL_TOKEN` / `pnpm stack:tools` |
| GitHub test CLI | `gh` in the core image and CI | Same git remote; no GitHub coupling in domain code | `GH_TOKEN` / `gh auth login` |

Nothing in the table is a rewrite. Every row is a configuration change, because
each vendor surface is reached through a seam rather than imported into domain
code.

---

## What stays vendor-shaped, deliberately

Two things are *chosen*, not inherited, and are worth re-deciding rather than
defending:

- **`eve` and the Workflow SDK are Vercel-authored.** Both are open source and
  both document a self-hosted path, so the risk is direction-of-travel, not a
  locked door. The mitigation is that agent behavior lives in `agent/` as
  markdown and typed tools — the same authored directory eve reads on any host.
- **The Vercel AI Gateway is a convenient default, not a requirement.** Set
  `MSTRMND_MODEL_BASE_URL` and model traffic goes through infrastructure we
  operate instead. The gateway remains first in precedence only when no
  self-hosted gateway is configured.

---

## How the container is composed

Off Vercel, `withEve` does not fold the agent into the Next server — it bakes a
rewrite from `/eve/v1/*` to a loopback port into the production route manifest.
The self-hosted image therefore runs **two processes**, which is the entire
difference from the platform deployment:

```
node .output/server/index.mjs   # eve agent runtime (Nitro) on 127.0.0.1:4274
node server.js                  # Next.js standalone on 0.0.0.0:3000 → proxies /eve/v1/*
```

`docker-entrypoint.sh` starts the runtime, waits for `/eve/v1/health`, then
starts the UI, and exits the container if either dies. The port is compiled into
the route manifest, so the build and the runtime must agree on
`EVE_NEXT_PRODUCTION_PORT` (the `EVE_PORT` build arg keeps them aligned).

Two build-shape details worth keeping:

- `outputFileTracingRoot` is pinned to the app directory. `mstrmnd-os` is a
  nested pnpm workspace, so without it Next traces up to the outer lockfile and
  emits `.next/standalone/mstrmnd-os/server.js` instead of a flat root.
- `outputFileTracingIncludes` names `@swc/helpers` explicitly. pnpm's symlinked
  store hides it from the tracer, and `node server.js` fails on
  `MODULE_NOT_FOUND` without it.

## Leaving, concretely

### 1. Run the whole stack off-platform

```bash
# Core host (API / MCP / ADK / cron) + Postgres
docker compose -f infrastructure/docker-compose.stack.yml up --build core postgres

# Same plus OS (eve/Next) — longer image build
AUTH_SECRET=$(openssl rand -hex 32) \
  docker compose -f infrastructure/docker-compose.stack.yml --profile os up --build
```

`core` answers on `:8080`. OS answers on `:3000` with the eve runtime same-origin
at `/eve/v1/*`. Verify:

```bash
curl http://localhost:8080/health
curl http://localhost:8080/adk
curl http://localhost:3000/eve/v1/health   # with --profile os
```

### 2. Or build the image alone

```bash
docker build -f infrastructure/Dockerfile.core -t mstrmnd-core .
docker run -p 8080:8080 -v mstrmnd-vault:/data/vault mstrmnd-core

cd mstrmnd-os
docker build -t mstrmnd-os .
docker run -p 3000:3000 --env-file .env -v mstrmnd-eve:/app/.eve mstrmnd-os
```

The image is plain Node. It runs unchanged on ECS/Fargate, Cloud Run, Fly,
Railway, Kubernetes, or one VPS.

### 2a. Or pull the promoted core image

`.github/workflows/stack-publish.yml` promotes `mstrmnd-core` to GHCR as one
multi-arch manifest, so the same tag pulls natively on x86_64 and arm64 hosts:

| Tag | Moves when |
|---|---|
| `ghcr.io/s7331331337s/mstrmnd-core:latest` | every successful publish from `main` (push or nightly) |
| `ghcr.io/s7331331337s/mstrmnd-core:<full git sha>` | never — pin this in production |

A tag is pushed only after the `calibrate` job passes **and** each platform
image boots and answers `/health` and `/adk` (arm64 is exercised under QEMU).
Each push carries OCI labels, provenance, and an SBOM.

```bash
docker pull ghcr.io/s7331331337s/mstrmnd-core:latest
docker run -p 8080:8080 -e MSTRMND_MODEL_PROVIDER=openai-compatible \
  -e MSTRMND_MODEL_BASE_URL=... -e MSTRMND_MODEL_API_KEY=... \
  -v mstrmnd-vault:/data/vault ghcr.io/s7331331337s/mstrmnd-core:latest

# Compose without a local build (core only; OS still builds from source):
export MSTRMND_CORE_IMAGE=ghcr.io/s7331331337s/mstrmnd-core:latest
docker compose -f infrastructure/docker-compose.stack.yml pull core
docker compose -f infrastructure/docker-compose.stack.yml up --no-build core postgres
```

Host notes:

| Host | Arch | How it pulls |
|---|---|---|
| VPS / Compose / Kubernetes | amd64 or arm64 | Direct from GHCR; the runtime picks the matching manifest |
| ECS/Fargate (incl. Graviton), Fly, Railway | amd64 or arm64 | Direct from GHCR (public package, or a registry credential for private) |
| Cloud Run | amd64 | Cloud Run cannot pull from GHCR directly. Mirror through an Artifact Registry **remote repository** pointed at `ghcr.io`, then set that path in `infrastructure/cloudrun.yaml` |
| Apple Silicon / Pi-class boxes | arm64 | Direct from GHCR, no `--platform` emulation |

The GHCR package inherits the repository's visibility. Hosts without GitHub
credentials need the package set to public (package settings on GitHub), or a
`docker login ghcr.io` with a `read:packages` token.

Other architectures fail the build on purpose: `Dockerfile.core` accepts only
`TARGETARCH=amd64|arm64`, because supercronic and `gh` are fetched as
per-arch release binaries.

**Verified locally** (Node 24, no Vercel credentials, no platform APIs):
`eve build` produces the Nitro runtime and it answers `/eve/v1/health`;
`next build` produces a flat standalone server; the standalone server proxies
`/eve/v1/health` through to the runtime and serves the UI. What is *not* yet
verified is a real `docker build` of the image and the Docker sandbox backend
against a live daemon — do that once before treating the exit path as rehearsed.

### 3. Route the proxy correctly

A reverse proxy must forward **both** prefixes without rewriting them:

- `/eve/` — health, sessions, streams, channels, tools, subagents
- `/.well-known/workflow/` — workflow callbacks

Forwarding only `/eve/` lets a session start and then stall when its callback
cannot reach the runtime.

### 4. Keep state where you can carry it

- Postgres holds users and the Third-Mind. Any provider; `DATABASE_URL` decides.
- `/app/.eve` holds durable session and run state under the local Workflow
  world. Mount it on persistent storage, or bind an external world with
  `MSTRMND_WORKFLOW_WORLD` at build time.

---

## Environment reference

| Variable | Default | Purpose |
|---|---|---|
| `MSTRMND_STANDALONE` | auto (`1` off Vercel) | Force/suppress the standalone Next.js build |
| `MSTRMND_WORKFLOW_WORLD` | unset → local file world | Workflow world package, read at **build** time |
| `MSTRMND_SANDBOX` | `auto` | `vercel` \| `docker` \| `justbash` |
| `MSTRMND_SANDBOX_NETWORK` | `deny-all` | Sandbox egress policy |
| `MSTRMND_SANDBOX_IMAGE` | eve's published image | Base image for the container/VM backends |
| `MSTRMND_MODEL_BASE_URL` | unset | Self-hosted OpenAI-compatible gateway; wins over the AI Gateway |
| `MSTRMND_MODEL_API_KEY` | unset | Credential for that gateway |
| `MSTRMND_PROVIDER` | precedence | `compatible` \| `gateway` \| `anthropic` \| `openai` \| `xai` \| `perplexity` |
| `MSTRMND_MODEL_PROVIDER` | no default | intelligence-core / MCP: `gateway` (keyless OIDC on Vercel), `openai` / `openai-compatible`, or `echo` (test / explicit opt-in only) |
| `MSTRMND_MODEL` | `google/gemini-2.5-flash` (core gateway) | Gateway primary model id (also the OS / Board default when set) |
| `MSTRMND_MODEL_FALLBACKS` | `openai/gpt-oss-120b` (core gateway) | Comma-separated Gateway fallback model ids; empty disables |
| `MSTRMND_VGPU_MCP_URL` | `https://vgpu.sh/api/mcp` | vgpu docs/examples MCP (modern HTTP `2026-07-28`); eve 0.38's MCP client still speaks legacy initialize, so Maestro uses `agent/lib/vgpu-mcp.ts` instead of `defineMcpClientConnection` |
| `DATABASE_URL` | file-backed dev store | Any Postgres |
| `AUTH_SECRET` | — | Shared by the app and the agent; required in every environment |
| `MSTRMND_MODEL_FAST` | `MSTRMND_MODEL` | Model id for Board `fast` hint |
| `MSTRMND_MODEL_CAPABLE` | `MSTRMND_MODEL` | Model id for Board `capable` hint |
| `BOARD_DAILY_REQUEST_LIMIT` | `200` | Per-workspace Board completions per UTC day |
| `BOARD_MAX_PROMPT_CHARS` | `48000` | Max system + messages size for one Board turn |
| `BOARD_CORS_ORIGIN` | `*` | Allowed origin for Board web → OS |
| `MSTRMND_HOME` | `./.mstrmnd` | File home for Board budget/audit (and other OS files) |
| `MSTRMND_CORE_IMAGE` | `mstrmnd-core:local` | Compose: core image to run; set to a GHCR tag to pull instead of build |
| `MSTRMND_HOST_MODE` | `all` | Core image: `all` \| `api` \| `mcp` \| `mcp-stdio` \| `cli` \| `calibrate` \| `cron` |
| `MSTRMND_PUBLIC_URL` | unset | Public base URL written into the ADK / A2A agent card |
| `MSTRMND_APPROVE_TOKEN` | unset | Required header `X-MSTRMND-APPROVE` to publish HTTP drafts |
| `VERCEL_TOKEN` | unset | Optional read-only Vercel SDK probe (`pnpm stack:tools -- --live`) |
| `GH_TOKEN` | unset | Optional GitHub CLI probe (`gh api`, `gh run list`) |

`auto` sandbox selection uses eve 1.0's `DefaultSandbox`, which picks the
provider once, at `eve build` time: Vercel Sandbox when built on Vercel, then
Docker when a daemon is reachable during the build, and just-bash only under
`eve dev` / `eve eval`. A production build with neither Vercel nor Docker
succeeds but cannot open a sandbox, so self-hosted builds should set
`MSTRMND_SANDBOX` explicitly. eve 1.0 removed the microsandbox provider.

**Egress is default-closed.** `MSTRMND_SANDBOX_NETWORK` defaults to `deny-all`
because `execute_code` runs model-authored commands. Open it deliberately, per
environment, and prefer the Vercel backend when you
need a domain allow-list rather than an on/off switch — the Docker backend
supports only all-or-nothing egress.

---

## Rules that keep this true

Enforced by [`.cursorrules`](../.cursorrules) and reviewed on every PR:

1. Domain code — agents, tools, subagents, skills, schemas — never imports a
   hosting SDK. Tools call `ctx.getSandbox()`; the backend is named once, in
   `agent/sandbox.ts`. `@vercel/sandbox` is no longer a direct dependency at all
   — eve carries its own copy behind the `vercel()` backend.
2. New infrastructure coupling arrives as an adapter plus an environment switch,
   with a documented non-Vercel path, or it does not arrive.
3. Every row above stays honest. If a coupling is added and cannot be swapped,
   say so in this table instead of leaving it undiscovered.
4. Vendor data shapes translate into the schemas in `packages/schemas` at the
   edge. That boundary is what makes the swap a configuration change.
