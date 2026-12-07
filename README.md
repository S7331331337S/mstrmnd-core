<div align="center">

<img src="assets/banner-chromatic.svg" width="100%" alt="MSTRMND: models change, the intelligence layer persists." />

<br/>

[![mstrmnd.dev](https://img.shields.io/badge/mstrmnd.dev-0B0B0F?style=for-the-badge&logo=vercel&logoColor=7C7CF0&labelColor=0B0B0F&color=7C7CF0)](https://mstrmnd.dev)
[![runtime](https://img.shields.io/badge/runtime-model--agnostic-0B0B0F?style=for-the-badge&labelColor=0B0B0F&color=3ED9A6)](#runtime-loop)
[![doctrine](https://img.shields.io/badge/doctrine-mstrmnd.md-0B0B0F?style=for-the-badge&labelColor=0B0B0F&color=FF5A1F)](https://github.com/S7331331337S/mstrmnd.md)
[![contact](https://img.shields.io/badge/hello@mstrmnd.ai-0B0B0F?style=for-the-badge&logo=gmail&logoColor=white&labelColor=0B0B0F&color=2a2a35)](mailto:hello@mstrmnd.ai)

</div>

# MSTRMND Core

**Executable operational intelligence infrastructure.**

> Models change. The intelligence layer persists.

## `// MSTRMND-CORE`

```text
┌────────────┐   ┌────────────┐   ┌───────────────┐   ┌────────────┐
│  CONTEXT   │──▶│   MEMORY   │──▶│ ORCHESTRATION │──▶│   SKILLS   │
│ goals·data │   │ ranked·own │   │ route·delegate│   │  packaged  │
└────────────┘   └────────────┘   └───────────────┘   └─────┬──────┘
                                                            │
┌────────────┐   ┌────────────┐   ┌───────────────┐   ┌─────▼──────┐
│ CONTINUOUS │◀──│ EVALUATION │◀──│  GOVERNANCE   │◀──│   TOOLS    │
│  LEARNING  │   │ scorecards │   │ policy·approve│   │ harnessed  │
└─────┬──────┘   └────────────┘   └───────────────┘   └────────────┘
      │
      └──────────▶  feeds back into CONTEXT   [ loop closed ]
```

Providers are interchangeable. The runtime routes across them, enforces policy, and persists state so agents keep working when the model underneath changes.

### Runtime loop

| Phase | Directive |
| :-- | :-- |
| **01 · Context** | Load goals, systems, data, constraints, and users. |
| **02 · Plan** | Define architecture and standards. |
| **03 · Orchestrate & Build** | Ship runtime, product, and infrastructure. |
| **04 · Evaluate & Learn** | Close the loop with scorecards and testing. |

MSTRMND Core is the runtime implementation of the doctrine defined in [`mstrmnd.md`](https://github.com/S7331331337S/mstrmnd.md).

`mstrmnd.md` defines what MSTRMND believes, how its systems should behave, and the standards every agent, skill, connector, workflow, and client deployment must follow.

`mstrmnd-core` implements those standards in software.

## Canonical Positioning

> MSTRMND installs the intelligence layer between a company's vision and its daily execution.

MSTRMND Core provides the model-agnostic runtime for context, memory, orchestration, skills, tools, governance, evaluation, and continuous learning.

## Repository Relationship

| Repository | Role |
|---|---|
| `mstrmnd.md` | Canonical company doctrine, architecture standards, commercial model, agent specifications, brand rules, research standards, and roadmap |
| `mstrmnd-core` | Executable runtime, packages, adapters, workflows, policies, observability, and agent implementations |

When implementation and doctrine conflict, the current merged version of `mstrmnd.md` is authoritative until an explicit architecture decision updates both repositories.

## Operating Loop

```text
Vision
  ↓
Context + Memory
  ↓
Planning
  ↓
Orchestration
  ↓
Execution
  ↓
Evaluation
  ↓
Learning
  ↺
```

## Current Systems

- Hermes agent runtime
- MCP interface layer
- **Board** — Expo decision-room (`apps/board`): specialist agents + Chair, extracted from the Expo skills fork
- Obsidian-backed context and memory
- identity profile loading
- ranked memory search
- memory graph construction
- connector workspace package
- multimodal and vision foundations
- creative and editorial intelligence workers

The local-first Obsidian implementation remains an important reference adapter. It is not the boundary of the platform.

## Target Runtime Capabilities

MSTRMND Core is evolving toward:

- company, workspace, user, role, project, and agent context
- model-agnostic provider routing
- persistent memory and knowledge graphs
- agent, skill, tool, and connector registries
- durable workflow orchestration
- policy and permission enforcement
- approval gates for consequential actions
- budget and consumption controls
- evaluations and regression testing
- cost, quality, and business-outcome telemetry
- auditable execution histories
- tenant-aware credentials and data boundaries

## Package Direction

Existing packages should be preserved and progressively aligned with these domains:

```text
@mstrmnd/context
@mstrmnd/memory
@mstrmnd/orchestrator
@mstrmnd/model-router
@mstrmnd/skills
@mstrmnd/tools
@mstrmnd/connectors
@mstrmnd/policy
@mstrmnd/workflows
@mstrmnd/evals
@mstrmnd/observability
@mstrmnd/schemas
```

This list is a target architecture, not a requirement to create empty packages. New packages should be introduced only when they own real behavior and a stable contract.

## Identity and Tenancy

The runtime must generalize identity beyond a single person or vault.

Supported identity scopes should include:

- organization
- workspace
- user
- operator role
- brand
- client
- project
- agent
- workflow

Every memory, credential, policy, tool call, and artifact must carry an explicit scope. Cross-scope access should be denied by default.

See [`docs/runtime-boundaries.md`](docs/runtime-boundaries.md) and [`docs/modernization-roadmap.md`](docs/modernization-roadmap.md).

Hosting is an adapter on the same terms as any other vendor: what couples the
runtime to a platform, what replaces it, and how to verify the replacement is
tracked in [`docs/portability.md`](docs/portability.md).

## Local MVP — Quick Start

### Prerequisites

- Node.js 24.x (see `.nvmrc`)
- pnpm 10+
- an Obsidian vault on disk

### 1. Install

```bash
pnpm install
```

### 2. Configure vault path

```bash
cp .env.example .env
# Set OBSIDIAN_VAULT_PATH if not using the default.
```

Default vault path:

```text
~/Documents/Obsidian Vault
```

### 3. Add identity + company + operator profiles

```bash
cp templates/identity.md templates/company.md templates/operator.md "$OBSIDIAN_VAULT_PATH/"
```

Or bootstrap a standalone operator pack:

```bash
pnpm operator:init --dir ../my-operator
export OBSIDIAN_VAULT_PATH="/absolute/path/to/my-operator"
```

### 4. Smoke test Hermes (orchestrator)

```bash
MSTRMND_ALLOW_ECHO=1 MSTRMND_MODEL_PROVIDER=echo OBSIDIAN_VAULT_PATH="/path/to/your/vault" pnpm hermes -- --goal "Summarize operator context" --dry-run
```

Expected: context summary, doctrine ref, workspace mounts, run status `succeeded` (EchoProvider; offline simulation, opt-in via `MSTRMND_ALLOW_ECHO=1`).

### 5. Connect through MCP (plugin)

Add the server to Cursor or another MCP-compatible client:

```json
{
  "mcpServers": {
    "mstrmnd": {
      "command": "pnpm",
      "args": ["--filter", "@mstrmnd/mcp-server", "start"],
      "cwd": "/path/to/mstrmnd-core",
      "env": {
        "OBSIDIAN_VAULT_PATH": "/path/to/your/vault"
      }
    }
  }
}
```

Project Cursor MCP also includes the public [vgpu](https://vgpu.sh) docs/examples server in [`.cursor/mcp.json`](.cursor/mcp.json). Maestro reaches the same endpoint through `vgpu_docs` / `vgpu_examples`.

Tools:

| Tool | Description |
|---|---|
| `search_memory` | Ranked search over note titles, tags, and content |
| `get_note` | Retrieve note content by path or title |
| `get_identity` | Return the parsed identity profile |
| `get_context` | Assembled ContextPack (company, operator, doctrine, memory) |
| `list_workspace` | List files/folders under a mount |
| `read_file` | Read a mount-relative file (size-capped) |
| `write_file` | Stage a draft under `.mstrmnd/drafts/`; does not publish until `approve_write` |
| `approve_write` | Publish a staged draft to its target (human-approval step) |
| `list_agents` | Registered agent specs |
| `run_agent` | Dispatch an orchestrator run |

### 6. Verify

```bash
pnpm verify
pnpm hermes -- --dry-run
```

### Board (decision room)

Isolated Expo app — not part of the root pnpm workspace. Uses its own npm lockfile.

```bash
npm --prefix apps/board ci
pnpm board:typecheck
pnpm board:test
pnpm board:web
```

See [`apps/board/README.md`](apps/board/README.md). Live rooms sign in to `mstrmnd-os` and stream through `/api/board/complete`. No vendor API key lives on the device.

### Portable stack (API / MCP / ADK / CLI)

Same runtime, four hosts, one image:

```bash
pnpm host                  # HTTP API + MCP streamable HTTP + ADK on :8080
pnpm mcp                   # MCP stdio (Cursor plugin)
pnpm hermes -- --dry-run   # CLI
pnpm calibrate             # regression against fixtures/calibration; skips (exit 0) when no model provider is configured
pnpm stack:tools           # Vercel CLI + @vercel/sdk + GitHub CLI versions
pnpm stack:tools -- --live # read-only Vercel projects + gh run list (tokens optional)
pnpm --filter @mstrmnd/stack-tools exec vercel --version
gh --version
```

```bash
docker compose -f infrastructure/docker-compose.stack.yml up --build core postgres
curl http://localhost:8080/health
curl http://localhost:8080/adk
curl -X POST http://localhost:8080/v1/runs \
  -H 'content-type: application/json' \
  -d '{"goal":"Summarize Operator Zero","dryRun":true}'
```

OS (eve/Next) is a second image. Add it with `--profile os` (port 3000). Cloud Run spec: `infrastructure/cloudrun.yaml`. Vercel still deploys `mstrmnd-os/` as before.

HTTP routes: `/health`, `/ready`, `/v1/context`, `/v1/doctrine`, `/v1/memory`, `/v1/workspace`, `/v1/agents`, `/v1/runs`, `/v1/tools`, `/mcp`, `/adk`, `/.well-known/agent.json`. Workspace publishes still need `X-MSTRMND-APPROVE`. Network runs never publish. `/v1/tools` reports Vercel CLI + `gh` versions; it does not call vendor APIs.

### Host integration

Hermes CLI, MCP, and the HTTP host all boot via `createRuntime()` in `@mstrmnd/intelligence-core`. Configure:

- `OBSIDIAN_VAULT_PATH` — vault or operator-pack root
- `MSTRMND_MODEL_PROVIDER` — **required, no default** (including on Vercel): `gateway` (keyless Vercel AI Gateway via project OIDC), `openai` / `openai-compatible`, or `echo` (offline simulation; allowed only when `NODE_ENV=test` or `MSTRMND_ALLOW_ECHO=1`, fails closed everywhere else including `NODE_ENV` unset and `VERCEL_ENV` preview/production)
- `MSTRMND_MODEL_API_KEY` or `OPENAI_API_KEY` — required when provider is openai*
- `MSTRMND_MODEL_BASE_URL` — Chat Completions base (default `https://api.openai.com/v1`)
- `MSTRMND_MODEL_NAME` — openai / openai-compatible model id (default `gpt-4o-mini`)
- `MSTRMND_MODEL` — gateway primary model id (default `google/gemini-2.5-flash`)
- `MSTRMND_MODEL_FALLBACKS` — comma-separated gateway fallback model ids (default `openai/gpt-oss-120b`; set empty to disable)
- Doctrine: `pnpm doctrine:sync` then pinned `doctrine.pin.json`

To enable `run_agent` on the Vercel project `mstrmnd-core-mcp-server`, set `MSTRMND_MODEL_PROVIDER=gateway` on that project (Preview and/or Production) and make sure OIDC is enabled. This repository does not set that env for you. No API key is required: the Gateway call authenticates with the platform OIDC token. The default Operator Zero boundary stays deny-all for other hosts; selecting `gateway` allows egress only to `ai-gateway.vercel.sh`.

Example (real model, OpenAI-compatible):

```bash
export MSTRMND_MODEL_PROVIDER=openai
export MSTRMND_MODEL_API_KEY=sk-...
pnpm hermes -- --goal "Summarize operator context"
```

See `templates/operator-pack/mstrmnd.host.json` for a full host example.

## Optional iCloud Vault Map

```bash
python3 scripts/sync-vault-map.py --dry
python3 scripts/sync-vault-map.py
# Or:
bash scripts/run-icloud-map.sh
```

## Engineering Rules

- Keep providers replaceable.
- Keep adapters separate from domain logic.
- Define typed contracts before adding agents or tools.
- Require explicit scope for memory and credentials.
- Log every consequential tool call.
- Use approval gates for money, deletion, publishing, external communication, and permission changes.
- Measure cost per successful outcome, not token volume alone.
- Do not create autonomous behavior without evaluation and revocation paths.
- Prefer substantive implementation over placeholder package trees.

## Status

Current state: Operator Zero intelligence layer — context packs, workspace mounts (list/read/stat plus policy-gated writes: draft → human approval → publish), Hermes orchestrator (parent + `workspace-scout` sub-agent, model-proposed tools, fail-closed ThreatBoundary with per-tool `evaluateBoundaryAction`), shared runtime factory, MCP (stdio + HTTP), HTTP host + ADK card, echo calibration (CI + nightly), portable core image published to GHCR (`ghcr.io/s7331331337s/mstrmnd-core:latest` and `:<sha>`, amd64 + arm64), operator-pack template, doctrine pin. Model providers: `gateway` (keyless Vercel AI Gateway), `openai` / `openai-compatible`, plus `echo` (offline simulation for tests/CI only; must be selected explicitly).

**Tests:** 37 automated test files — `packages/intelligence-core` (7), `packages/plugin` (1), `packages/schemas` (1), `apps/*` (5), `mstrmnd-os/lib` (2), `mstrmnd-os/tests` (19), `apps/board` (1, bun), `mstrmnd-design-lab` (1). All but the design-lab test run in CI (`verify`, `mstrmnd-os`, `board` jobs). Run root tests with `pnpm test`, OS tests with `pnpm --dir mstrmnd-os test:tools`.

Hermes/MCP (`@mstrmnd/intelligence-core`) and eve OS (`mstrmnd-os`) are two runtimes until a later adapter. Both pin Node `24.x`; `ci.yml` reads `.nvmrc`. CI runs `mstrmnd-os` typecheck, `test:tools`, and `next build` in its own job; it is not part of the root pnpm workspace.

**`mstrmnd-os` on `main`:** Maestro (eve) with researcher / critic / memory-keeper subagents, attachments, generative-UI cards, model switcher; Field (`/field`); Board hosted turns. Behind flags: `os-redesign` (production only with `MSTRMND_UI_REDESIGN=1`), Plugins MCP registry (`/plugins`, off unless `MSTRMND_PLUGINS=1`), Labs (`/labs/brief-extractor`, `/labs/steer`; never in production). A Workflow SDK long-run proof of concept exists for non-production. The standalone design lab lives in `mstrmnd-design-lab/`.

**Also on `main`:** core plugin SDK `@mstrmnd/plugin` (third-party tools limited to `read` / `stage`; `MSTRMND_CORE_PLUGINS` selects only from the code-reviewed `TRUSTED_PLUGIN_PACKAGES` allowlist); durable resumable runs (approval suspends a run, never auto-publishes); real AI Gateway embeddings (`MSTRMND_EMBEDDING_MODEL`, default `openai/text-embedding-3-small`); typed audit / policy / trace / eval contracts with JSON Schemas in `docs/schemas/`; multi-arch (amd64 + arm64) GHCR core image. All workflows read Node from `.nvmrc`.

**Still thin:** no app calls `semanticSearch` yet; `@mstrmnd/agents` is unused; the human-approval gate covers workspace writes only.

**Deferred:** PRESS / editorial governance; un-gated workspace writes.

**Agents:** read [`docs/MASTER.md`](docs/MASTER.md) before planning or coding. The status stamp there is the source of **Next**.

## Architecture Specification

```bash
python -m pip install reportlab
python scripts/generate_arch_spec.py \
  --output /tmp/MSTRMND_Core_Technical_Architecture_Specification.pdf
```

Remote provider access now requires an explicit host-supplied boundary and per-call budget reservation; see [provider configuration and cleanup decisions](docs/pr-cleanup-2026-09-14.md#remote-provider-compatibility). Echo is offline-only (`NODE_ENV=test` or `MSTRMND_ALLOW_ECHO=1`) and is never a default.

## `// TOKENS`

<div align="center">

![obsidian](https://img.shields.io/badge/OBSIDIAN-0B0B0F?style=for-the-badge&labelColor=0B0B0F&color=23232e)
![field-orange](https://img.shields.io/badge/FIELD_ORANGE-FF5A1F?style=for-the-badge&labelColor=0B0B0F)
![violet](https://img.shields.io/badge/VIOLET-7C7CF0?style=for-the-badge&labelColor=0B0B0F)
![mint](https://img.shields.io/badge/MINT-3ED9A6?style=for-the-badge&labelColor=0B0B0F)

</div>

<div align="center">

<sub><code>MSTRMND LABS</code> · REMOTE / GLOBAL · OPEN SOURCE / OPEN MIND / OPEN INTELLIGENCE</sub>

</div>
