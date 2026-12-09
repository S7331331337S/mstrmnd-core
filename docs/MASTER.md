# MSTRMND Core — Agent Master Plan

**Read this first.** Every agent working in this repo (Claude, GPT, Grok, Copilot, Cursor Cloud, Hermes) should treat this file as the shared operating brief.

If this file conflicts with older docs or chat context, prefer: (1) hard invariants in `AGENTS.md`, (2) this master plan, (3) `mstrmnd.md` doctrine when pinned, (4) other docs.

---

## Mission

Build **MSTRMND** as a **model-agnostic agent intelligence layer** that sits between an operator’s vision and daily execution.

Models are interchangeable execution resources. This repo owns the persistent layer: **company / business / operator context**, memory, **agent orchestration** (agents + sub-agents), files/folders as first-class workspace substrate, skills/tools, policy, and evaluation.

Canonical product line:

> MSTRMND installs the intelligence layer between a company's vision and its daily execution.

### Delivery shape (in order)

| Form | Intent |
|---|---|
| **1. Runtime (this repo)** | Dogfood Operator Zero — context, orchestrator, agents, workspace files |
| **2. Transportable plugin** | Same layer loads into a host (Cursor MCP, CLI, agent harness) without forking core |
| **3. Onboarding template** | Repeatable pack that boots any harness with operator context + agent graph |

PRESS / editorial is **deferred** — keep the worker compiling, do not prioritize publish-gate work until the intelligence layer above is real.

---

## Strategy: Operator Zero first

We build the runtime by operating **ourselves** first, then productize the same framework for other operators.

| Stage | Who | What ships |
|---|---|---|
| **1. Operator Zero** | MSTRMND | Company + operator context, file/folder workspace, Hermes orchestrator, agents/sub-agents, doctrine-backed intelligence |
| **2. Plugin** | Same runtime | Host adapters (MCP, stdio, future harness SDKs) so the layer is transportable |
| **3. Template** | Other operators | Config + context pack that onboards a new company onto any supported harness |

### Implications for agents

- Prefer **context → orchestrator → agents → workspace files** over creative/editorial pipelines right now.
- Do not expand PRESS/`editorial_worker.py` unless explicitly requested.
- Extract packages only when they own real behavior (no empty `@mstrmnd/*` trees).
- Plugin/template work comes **after** Operator Zero can assemble context and run a parent agent with sub-agents against scoped files/memory.

---

## Repository roles

| Repo | Owns |
|---|---|
| [`mstrmnd.md`](https://github.com/S7331331337S/mstrmnd.md) | Doctrine: philosophy, standards, agent/skill/connector specs, brand, commercial, roadmap |
| **`mstrmnd-core` (this repo)** | Executable runtime: context, memory, orchestrator, agents, adapters, MCP plugin surface |

When implementation and doctrine conflict, update doctrine in `mstrmnd.md` first, then pin and adopt here.

Details: [`runtime-boundaries.md`](./runtime-boundaries.md), [`doctrine-integration.md`](./doctrine-integration.md).

---

## Current reality (code)

What actually works today:

- Obsidian vault → `MemoryEngine` + graph; scoped memory/identity/artifacts
- `assembleContext()` → `ContextPack` (doctrine pin + company/operator + identity + memory hits)
- `WorkspaceService` mounts with list/read/stat/write; writes stage under `.mstrmnd/drafts/` and publish only after human approval
- Hermes orchestrator shell: parent `operator-agent` + `workspace-scout` sub-agent (no default provider: `MSTRMND_MODEL_PROVIDER` is required; `echo` is offline-only via `NODE_ENV=test` / `MSTRMND_ALLOW_ECHO=1`; `openai` / `openai-compatible` when a key is set; `gateway` is keyless Vercel AI Gateway via OIDC). Parent executes **model-proposed** allowlisted tools (`evaluateBoundaryAction` on each dispatch). Interactive writes prompt `y/yes`; non-interactive and `--dry-run` never publish. `Orchestrator.createRun` is fail-closed on a `ThreatBoundary`; `createRuntime` attaches the Operator Zero default (deny-all egress, plus `ai-gateway.vercel.sh` only when `gateway` is selected and no custom boundary was supplied).
- Shared `createRuntime()` factory used by Hermes, MCP, and the HTTP host
- MCP tools: `search_memory`, `get_note`, `get_identity`, `get_context`, `list_workspace`, `read_file`, `write_file` (draft), `approve_write`, `list_agents`, `run_agent` (stdio + streamable HTTP)
- HTTP host (`@mstrmnd/host`): `/health`, `/v1/*`, `/mcp`, `/adk`, `/.well-known/agent.json`; CLI remains Hermes
- Portable stack: `infrastructure/Dockerfile.core` (Node 24 base) + `docker-compose.stack.yml` (core + Postgres; OS via `--profile os`). Compose pulls the core image with `MSTRMND_CORE_IMAGE`
- Core image publishing: `.github/workflows/stack-publish.yml` runs echo calibration + Hermes dry-run, smoke-tests each platform, then pushes `ghcr.io/s7331331337s/mstrmnd-core` (`latest` + full-sha tags, `linux/amd64` + `linux/arm64`) on relevant pushes to `main` and nightly (04:00 UTC)
- Stack test CLIs: `@mstrmnd/stack-tools` wraps `@vercel/sdk` + `vercel` CLI + `gh` (read-only probes)
- Operator pack template + `pnpm operator:init`
- Doctrine pin active; `pnpm verify` = `typecheck` + `doctrine:ci` + `pnpm test`
- **Automated tests:** 37 test files on `main` (see [Tests](#tests) below); 36 run in CI
- Editorial worker exists but is **out of active focus**
- **Maestro** (eve agent in `mstrmnd-os`): subagents `researcher` / `critic` / `memory-keeper`; memory, file, sandbox (`bash`, `execute_code`) and generative-UI tools (`show_chart`, `show_table`, `show_plan`, `show_shader`…); chat attachments in a private Blob store; model switcher; prod chat on Vercel AI Gateway with a fallback chain
- vgpu stack tools on Maestro (`vgpu_docs` + `vgpu_examples`; URL via `MSTRMND_VGPU_MCP_URL`)
- **Field** (`/field`) — public liquid-chrome raymarch: vgpu WebGPU with WebGL2 fallback
- **Board** (`apps/board`) — Expo SDK 58 decision-room: seven specialists + Chair, opening / crossfire / ruling. Live rooms stream through `mstrmnd-os` (`hosted`); offline demo stays for tests. EAS project + EAS Update wired. Isolated from the pnpm workspace.
- **OS hardening:** `AUTH_SECRET` fails closed in production; least-privilege DB role + RLS on `users` / `observations`; Board `recordUse` best-effort; `thirdMind` fails closed on Vercel
- **Feature-flagged OS surfaces** (Flags SDK, listed in the Vercel Toolbar):
  - `os-redesign` — on in preview/dev; production only when `MSTRMND_UI_REDESIGN=1` is set on the project
  - **Plugins** (`/plugins`, [`plugins.md`](./plugins.md)) — MCP-first connection registry + Maestro-as-MCP at `/eve/v1/mcp`; **off** unless `MSTRMND_PLUGINS=1`. This is an in-app MCP registry, not the plugin SDK.
  - **Labs** — `/labs/brief-extractor` ([`labs-brief-extractor.md`](./labs-brief-extractor.md)) and `/labs/steer` on AI SDK 7.1 native steering ([`labs-steer.md`](./labs-steer.md)); preview/dev only, always off in production by code
- **Durable workflows (Workflow SDK 5.8, OS only):** `workflows/long-run-poc.ts` started from `/api/poc/long-run` (non-production) — see [`long-running-agents.md`](./long-running-agents.md). `workflows/parallel-council.ts` now powers the approval-gated `coordinate_goal` eve workflow tool: four bounded model-only specialist passes, scoped recall, and unverified draft persistence. No unattended schedule or production activation is configured; see [`operator-zero-learning.md`](./operator-zero-learning.md).
- **Design lab** (`mstrmnd-design-lab/`) — standalone public Next app (port 3210, no env vars) mirroring the OS design layer: `/lab/light-field`, `/lab/chrome-bits`, `/lab/mixing-desk` (preview only), plus controls / gradients / shader / genui pages. Not in either pnpm workspace and not in CI. See [`design-layer.md`](./design-layer.md).

What is still thin / next:

- Extra harness adapters (HTTP + MCP HTTP + ADK card + CLI are landed; core plugin SDK `@mstrmnd/plugin` landed, see [plugins.md](./plugins.md#core-plugin-sdk-mstrmndplugin))
- Plugin distribution (signed/pinned plugin packages; today `MSTRMND_CORE_PLUGINS` selects only from the code-reviewed `TRUSTED_PLUGIN_PACKAGES` allowlist)
- Embeddings are real (`VectorEngine` → AI Gateway `embedMany`, model from `MSTRMND_EMBEDDING_MODEL`, default `openai/text-embedding-3-small`), but no app calls `MemoryEngine.semanticSearch` yet; `@mstrmnd/agents` (`VisionAgent`) is not imported by any app
- Durable runs (`workflow-engine.ts`, file-backed `FileRunStore` under `.mstrmnd/runs`, stage → approve → publish as resumable steps) live in intelligence-core hosts (CLI / MCP / HTTP host / container), not on Vercel Functions; `parallel-council` uses bounded model-only role passes, not tool-using eve subagent sessions
- Evaluation: echo calibration (`fixtures/calibration/cases.json`) plus typed eval / scorecard / regression-gate contracts in `@mstrmnd/schemas` (no live eval runner yet); Board audit is a JSONL/console log in `mstrmnd-os/lib/board-audit.ts`
- Multi-operator managed deploy
- Extract Board packages only after the app runs intact (`deliberation`, `agent-roster`, `model-router`, `design-tokens`)
- Open GitHub issues for Operator Zero: Onboard MVP (#93), Skill Pack (#92), Cockpit (#91), Writeback (#90); pg `sslmode` warning (#66)

**Two runtimes (until a later adapter):** Hermes/MCP boot `@mstrmnd/intelligence-core` (root pnpm workspace). Board live path and Field boot eve inside `mstrmnd-os` (nested pnpm workspace). Both pin `engines.node` `24.x`, and `ci.yml` uses `.nvmrc` (24) for both. They do not share packages today. Do not fold `mstrmnd-os` into the root graph. CI runs `pnpm --dir mstrmnd-os typecheck` (`next typegen` then `tsc --noEmit`; `next-env.d.ts` is gitignored), `test:tools`, and `build` as a separate job.

**Versions on `main`:** Next.js 16.5.0, React 19.3.1, AI SDK (`ai`) 7.1.0 + `@ai-sdk/react` 4.0.195, eve 1.5.0, workflow 5.8.0 (all in `mstrmnd-os`); TypeScript 7, pnpm 10.34.9 at the root.

**Models:** intelligence-core providers are `gateway` (keyless Vercel AI Gateway via OIDC), `openai` / `openai-compatible` (Chat Completions), and `echo` (offline only). There is no default provider; CI sets `echo` explicitly under `NODE_ENV=test`.

### Tests

37 automated test files on `main` (`node:test` via `tsx --test` unless noted):

| Where | Files | Runs in CI via |
|---|---|---|
| `packages/intelligence-core/src` | `workspace-service`, `write-approval`, `orchestrator`, `model-provider`, `policy-boundary`, `vector-engine`, `workflow` (7) | `verify` → `pnpm test` |
| `packages/plugin/src`, `packages/schemas/src` | `plugin`, `contracts` (2) | `verify` → `pnpm test` |
| `apps/*/src` | `hermes/approval`, `mcp-server/mcp`, `host/http`, `host/calibrate`, `stack-tools/check` (5) | `verify` → `pnpm test` |
| `mstrmnd-os/lib` | `board-policy`, `proxy-paths` (2) | `verify` → explicit `tsx --test` step |
| `mstrmnd-os/tests` | 19 files (attachments, auth-secret, board-budget, db-rls, genui, labs-extractor, labs-steer, models, plugins, tool-schema, ui-flag, …) | `mstrmnd-os` → `test:tools` (`tests/*.test.ts`) |
| `apps/board` | `src/agents/providers/sse.test.ts` (bun) | `board` → `npm test` |
| `mstrmnd-design-lab/lib` | `controls.test.ts` (`node --test`) | **not in CI** |

---

## Target shape (create only with real behavior)

```text
@mstrmnd/schemas          ← exists (scope, provenance, audit, policy, memory…)
@mstrmnd/context          ← company / operator / task context assembly
@mstrmnd/memory           ← evolve from intelligence-core memory path
@mstrmnd/orchestrator     ← runs, agents, sub-agents, handoffs
@mstrmnd/agents           ← agent implementations (exists as scaffold)
@mstrmnd/workspace        ← folders, files, mounts (adapter-backed)
@mstrmnd/tools            ← bounded actions
@mstrmnd/connectors       ← exists (Obsidian + stubs)
@mstrmnd/policy           ← enforce PolicyDecision
@mstrmnd/plugin           ← host adapters (MCP first)
```

Full longer roadmap: [`modernization-roadmap.md`](./modernization-roadmap.md). Prefer **this file** for near-term priority.

---

## Active phase

**Intelligence layer core — landed (context, workspace, orchestrator, plugin factory, operator pack).**

Next hardening: plugin distribution and widening the human-approval gate beyond workspace writes. The core plugin SDK (`@mstrmnd/plugin`, allowlisted loading), durable resumable runs, real Gateway embeddings, and typed audit/policy/eval contracts are landed. HTTP host, MCP streamable HTTP, ADK card, echo calibration, the core container image, and its GHCR publish workflow are landed. Policy-gated workspace writes, model-proposed parent planning, `mstrmnd-os` typecheck + tests + build in CI, fail-closed ThreatBoundary attach, and per-tool `evaluateBoundaryAction` on dispatch landed. Providers: `gateway`, `openai` / `openai-compatible`; CI selects `echo` explicitly (`NODE_ENV=test`); there is no default provider.

Since 2026-09-23, most motion on `main` has been in `mstrmnd-os` (Maestro tools, attachments, generative UI, model switcher, redesign flag, flagged Plugins, preview-only Labs) and the design lab, plus Board on Expo SDK 58. None of that changes the Operator Zero order above.

PRESS reference workflow remains deferred.

---

## Shared backlog

Update checkboxes here when work lands.

### Done

- [x] Doctrine pin + sync + CI
- [x] Scope / provenance on memory, identity, artifacts
- [x] Obsidian adapter boundary (`MemorySourceRecord`)
- [x] Audit + policy schema contracts
- [x] Define **operator / company / business context** schema
- [x] Context assembler: doctrine + identity + memory → `ContextPack`
- [x] **Workspace** model: mounts, list/read/stat/write with path guards; drafts under `.mstrmnd/drafts/`
- [x] MCP tools for workspace + context (`get_context`, `list_workspace`, `read_file`, `write_file`, `approve_write`)
- [x] Run state / agent specs + orchestrator + EchoProvider
- [x] Hermes orchestrator shell (parent + workspace-scout sub-agent)
- [x] Shared `createRuntime` factory (MCP + Hermes plugin boundary)
- [x] Operator pack template + `pnpm operator:init`
- [x] **Host portability**: sandbox/durability/model-gateway adapters in
      `mstrmnd-os`, standalone build + self-host Dockerfile & compose stack,
      mobile client on a configured base URL, ledger in `portability.md`
- [x] **vgpu stack tool**: `vgpu_docs` / `vgpu_examples` wrap the public
      [vgpu.sh](https://vgpu.sh) MCP via `agent/lib/vgpu-mcp.ts`, plus
      `.cursor/mcp.json` for Cursor agents. Public `/field` demo: vgpu
      WebGPU path plus a matching WebGL2 fallback (chrome on true black).
- [x] **Board import**: extract `apps/mstrmnd` from `S7331331337S/skills` into
      `apps/board` with history; keep isolated from the pnpm workspace
- [x] Bounded CI repair orchestration: on CI failure, Codex proposes and
      verifies a minimal patch in a reviewable PR; stop after three failed rounds
- [x] Policy-gated workspace writes (draft → human approval → publish; no env bypass)
- [x] Richer parent loop: execute model-proposed allowlisted tools (still policy-checked)
- [x] CI typecheck for `mstrmnd-os` on Node 24 (kept out of the root pnpm workspace)
- [x] Fail-closed ThreatBoundary attach on `Orchestrator.createRun`
- [x] Per-tool `evaluateBoundaryAction` on orchestrator dispatch (deny / require-approval / allow)
- [x] `spawn_subagent` accepts common `agentId` aliases and defaults to the sole allowlisted registered sub-agent when omitted
- [x] Unit tests for workspace path escape, write approval, orchestrator, providers, policy boundary, Hermes approval, MCP, HTTP host, calibration, stack-tools (`pnpm test`)
- [x] Keyless AI Gateway provider (`gateway`) for intelligence-core / MCP `run_agent`; echo fails closed outside test
- [x] Root and `mstrmnd-os` `engines.node` pinned to `24.x`; `ci.yml` reads `.nvmrc`
- [x] `mstrmnd-os` CI job also runs `test:tools` and `next build`

### Next (Operator Zero)

- [x] Bounded OS learning-loop implementation: automatic scoped recall, approval-gated identity refinements, four-pass durable council drafts (production integration not yet verified)
- [ ] Validate signed-in council/identity approvals and deployed recovery against an isolated preview database
- [ ] Add atomic daily/currency admission and outcome evals before unattended agent schedules

- [x] Additional host transports beyond MCP stdio (HTTP API + MCP streamable HTTP + ADK agent card + core image)
- [x] Vercel SDK/CLI + GitHub CLI stack-tools (read-only test probes; not in domain code)
- [x] Publish the core image to GHCR (`stack-publish.yml`: `latest` + commit SHA, nightly)
- [x] Core plugin SDK (`@mstrmnd/plugin`, #126; env loading restricted to `TRUSTED_PLUGIN_PACKAGES`)
- [ ] Onboarding template
- [x] Dashboard first slice: session-gated `/dashboard`, led by the system's own state (Maestro/Hermes runs, workflow runs, audit) with Vercel surfaces as the operating/fusion layer; live where readable from the server runtime, the rest labelled not-yet-live with unblockers — branch `dashboards/first-slice`, preview only (Dec 9: preview live; unified workspace `/workspace` — Control/Chat/Monitor — and custom 404 built on the same branch)
- [x] Real embeddings behind `VectorEngine` (AI Gateway, #123)
- [ ] Wire `MemoryEngine.semanticSearch` into a caller
- [x] Align `stack-publish.yml` and `codex-ci-repair.yml` with `.nvmrc` (#119)
- [x] Multi-arch GHCR core image (#120)
- [x] Durable resumable runs + typed audit/policy/eval contracts (#125, #122)
- [ ] Run `mstrmnd-design-lab` `controls.test.ts` in CI

### Next (Board)

- [x] Verify Board intact here (typecheck, SSE tests, web export / demo)
- [x] Route Board model calls through `mstrmnd-os` (usage, policy, audit, budget)
- [x] Replace `EngineKind = "claude" | "demo"` with `"hosted" | "demo"`
- [x] After intact verification, return the Expo skills fork to upstream-tracking
- [ ] Later extract `packages/deliberation`, `agent-roster`, `model-router`, `design-tokens`

### Deferred (do not start unless asked)

- PRESS `/render` → approve → `/stage` governance
- Brand verify / Signal-on-publish wiring
- Full multi-tenant managed deploy
- Empty package scaffolding for optics
- Plugin SDK / onboarding template (HTTP/MCP/ADK/CLI hosts landed; SDK still later)
- Un-gated / auto-publish workspace writes (policy-gated draft → approve → publish is landed)

---

## Non-goals (current focus)

- Expanding editorial/PRESS as the primary dogfood loop
- Creating empty packages to look complete
- Treating MCP as the entire orchestrator (it is a **transport/plugin**, not planning)
- Building the client onboarding template before Operator Zero context + orchestrator work
- Broad autonomy without scoped context and clear agent/run boundaries

---

## Hard invariants

1. **Human approval** remains a hard stop for consequential actions when those paths exist.
2. **Editorial brand** (Platinum-only) still applies when PRESS runs — but PRESS is deferred.
3. **Providers stay replaceable.**
4. **Adapters ≠ domain.** Files/folders/Obsidian translate at the edge — and so
   does hosting. Domain code never imports a hosting SDK; new vendor couplings
   ship with a non-Vercel path and a row in [`portability.md`](./portability.md).
5. **Explicit scope** on memory, credentials, tool calls, artifacts, runs.
6. **Doctrine is pinned.** Never fetch mutable doctrine mid-run.

---

## Multi-agent collaboration rules

1. **Read `docs/MASTER.md` + `AGENTS.md` before planning or coding.**
2. Prefer small PRs; update this backlog on merge.
3. Do not re-prioritize PRESS in chat — change this file if priorities shift again.
4. Preserve vault → memory → MCP unless a PR deliberately migrates it.
5. Name reality accurately (scaffold vs shipped).
6. Stack: pnpm 10+ / Node 24.x (`.nvmrc`, `engines`) / turbo from repo root.
7. Verify: `pnpm verify`.
8. Doctrine changes in `mstrmnd.md`, then pin bump here.

---

## Quick pointers

| Need | File |
|---|---|
| Agent tooling + brand invariants | [`../AGENTS.md`](../AGENTS.md) |
| Longer phased roadmap | [`modernization-roadmap.md`](./modernization-roadmap.md) |
| Doctrine vs runtime | [`runtime-boundaries.md`](./runtime-boundaries.md) |
| Hosting lock-in + exit plan | [`portability.md`](./portability.md) |
| Doctrine sync | [`doctrine-integration.md`](./doctrine-integration.md) |
| Overview | [`../README.md`](../README.md) |
| Board decision-room | [`../apps/board/README.md`](../apps/board/README.md) |
| OS Plugins (MCP registry, flagged) | [`plugins.md`](./plugins.md) |
| Labs (preview only) | [`labs-brief-extractor.md`](./labs-brief-extractor.md), [`labs-steer.md`](./labs-steer.md) |
| Durable / long-running runs | [`long-running-agents.md`](./long-running-agents.md) |
| OS design layer + design lab | [`design-layer.md`](./design-layer.md) |
| Vercel-native OS features | [`vercel-features.md`](./vercel-features.md) |
| Next-sprint structure review (2026-09-03, historical; annotated 2026-12-07) | [`sprint-review-2026-09-03.md`](./sprint-review-2026-09-03.md) |

---

## Status stamp

- **Last aligned:** 2026-12-07, against `main` after #122, #125, #123, #126, #120, #124 (`84f85cd`). Only what is merged on `main` is recorded here; open PRs and in-flight branches are not.
- **Priority:** Operator Zero MVP — portable stack (core image + compose + GHCR) with API / MCP / ADK / CLI, now with the core plugin SDK.
- **Code maturity:** Operator Zero runtime with context pack, workspace mounts, policy-gated writes (draft → approve → publish), durable resumable runs (approval suspends, never auto-publishes), Hermes orchestrator, MCP (stdio + HTTP), HTTP host + ADK card, echo calibration (CI + nightly), core container image (multi-arch amd64 + arm64 on GHCR, smoke-gated per platform), `gateway` + `openai` / `openai-compatible` providers (no default provider; `echo` is test-only), real Gateway embeddings, typed audit / policy / trace / eval contracts (`@mstrmnd/schemas`, JSON Schemas in `docs/schemas/`), fail-closed ThreatBoundary on createRun with per-tool `evaluateBoundaryAction`; 37 test files (36 in CI); `mstrmnd-os` Maestro with flagged Plugins and preview-only Labs; Board on Expo SDK 58; standalone design lab
- **Plugin SDK:** `packages/plugin` (`@mstrmnd/plugin`) — `definePlugin`/`defineTool`, deny-all egress/credentials host, third-party effects limited to `read` / `stage`, env loading restricted to the `TRUSTED_PLUGIN_PACKAGES` allowlist, core tools re-expressed as the trusted `mstrmnd` plugin; MCP, HTTP `/v1/plugins`, and ADK card all serve from one plugin host
- **Next:** first rehearsed pull of the GHCR core image on an arm64 host and on Cloud Run (via Artifact Registry remote repo); plugin distribution; wire `semanticSearch` into a caller; extend the human-approval gate beyond workspace writes

## PR cleanup (2026-09-14)

- [x] Integrate the #33/#34/#36 stack on current main, preserving #31 writes and cockpit schemas.
- [x] Review #3/#16/#47 and record incompatible/deferred work with original source commits.
- See [PR cleanup decisions](pr-cleanup-2026-09-14.md) for recoverable work and enforcement limits.
