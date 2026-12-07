# Operator Zero: bounded, evidence-backed agent learning

This slice extends the existing Maestro/eve runtime, not a second platform.
It is **reviewable code, not an activated autonomous production system**.

## Implemented behavior

1. An authenticated Maestro turn recalls relevant Third-Mind observations and
   a bounded selection of approved identity refinements, memoized per turn and
   workspace. Content enters as a **user-role** instruction, never a system
   instruction. Retrieval uses the existing Postgres full-text/file adapter;
   it is not semantic/vector retrieval. Use separate sessions for hard caller
   isolation: changing the caller does not erase earlier replies/history.
2. `coordinate_goal` is an approval-gated eve workflow tool. It runs four
   checkpointed model-only passes: researcher → builder → critic → curator.
   Each sees the goal, acceptance criteria, bounded recalled context, and prior
   reports. These are specialist role prompts, **not** tool-using eve subagent
   sessions. The existing interactive subagents remain available separately.
3. The council writes a scoped `unverified-draft` observation, keyed by a hash
   of session ID + tool call ID for idempotent persistence. It does not execute
   patches, run tests on generated changes, publish, or verify its own claims.
   The record carries each role's text and model-reported input/output tokens.
4. `identity_revise` requires a separate human approval. It accepts an agent,
   interests, a learned self-description, confidence, and existing observation
   IDs from the same workspace. It stores a content-addressed refinement;
   retries do not create another version. Seed version 1 stays in reviewed
   source. Identity records cannot serve as their own evidence.
5. Ordinary `memory_write` calls cannot use the `__alliance/` namespace, so
   they cannot overwrite council or approved identity records. Memory remains
   untrusted even after review. Confidence is a declared estimate, not an eval.

Refinements supplement the seed rather than replacing each other. Recall is
bounded and relevance-ranked; it is not an exhaustive identity history or a
conflict-resolution mechanism. Use `memory_read` for a particular version.

## Controls and limits

- One approved council invocation: four model calls, 1,200 output tokens per
  call, 60-second abort deadline per call, 14,000 characters of recalled
  context, bounded goal and acceptance criteria. No model-selected tools.
- Both AI SDK retries and paid Workflow-step retries are disabled. An
  interrupted model step fails rather than silently spending again; the
  operator can approve a new run. Completed steps are checkpointed.
- These bounds are **not a currency-denominated budget**, provider reasoning
  token guarantee, project-wide daily limit, or guarantee about internal
  Gateway/provider routing attempts. No recurring schedules are enabled.
- No automatic merge, production deployment, schema migration, permissions
  change, or external publishing. Sandbox execution uses the existing separate
  `execute_code` approval and deny-by-default network adapter.
- The existing observations table is reused; no new DDL, infrastructure
  purchase, secrets, or dependencies. Production memory requires the existing
  Postgres connection and workspace/RLS setup. File storage is for local use,
  not concurrent production/serverless persistence.
- Records are application audit evidence, **not** a tamper-proof compliance
  log. Their referenced observations may later be edited. Snapshot evidence
  externally if immutable provenance is required.

## Try after reviewing the PR

In an authenticated preview chat, ask:

> Use coordinate_goal to improve Maestro's memory recall. Acceptance criteria:
> preserve workspace isolation; compare against a fixed retrieval fixture;
> propose the smallest patch, tests, and rollback. Treat outputs as drafts.

Approve that tool invocation. Expect four specialist reports and a saved draft
ID, not changed software. Ask to read the observation by ID. Have the critic
identify unsupported claims. For a durable learning, ask for `identity_revise`
using that observation ID, inspect the proposed interests and confidence, and
approve or deny separately. On the next turn, relevant context is recalled.

A production-safe self-improvement process remains: goal → council draft →
operator selects experiment → approved isolated code execution → reviewed PR →
CI + regression evals → human merge/rollout → measured result → observation →
reviewed identity refinement. The council implements the planning/learning
portion; it does not implement autonomous repository publication.

## Production activation decisions (not performed by this change)

1. Review/merge the PR and test the signed-in preview flow with a real app user
   and isolated preview database. Confirm RLS using `TEST_DATABASE_URL` against
   a throwaway branch, never production. Do not use a shared dev workspace.
2. Set an explicit currency budget and model policy before unattended work.
   A four-call cap alone is insufficient. Add atomic per-workspace admission,
   daily quotas, alerts, and a kill switch before enabling schedules.
3. Select one measurable business/software outcome, baseline, evaluation set,
   and operator. Avoid an open-ended “improve everything” instruction.
4. Add scheduled Workflow wake-ups only after idempotent admission, limits,
   cancellation, and outcome evaluation have been exercised. Cron should
   enqueue bounded work, not hold an always-running agent process.
5. Extend the existing Sandbox adapter for code experiments and an authorized
   repository connector for draft PRs. Preserve independent approval for
   consequential writes. Never hand the agent credentials for self-escalation.

## Infrastructure fit

- **eve:** existing authenticated chat, dynamic context, approvals, durable tool.
- **Workflow:** checkpoints and recovery through eve's configured Workflow world.
- **AI Gateway:** existing replaceable model adapter and model routing.
- **Postgres:** workspace-scoped memory, identity refinements, council drafts.
- **Sandbox:** existing isolated, independently approved code execution.
- **Blob:** existing attachment/artifact storage; no new bucket is provisioned.
- **Git + CI:** human-reviewed software changes; existing bounded CI repair.

No new host coupling is introduced. Self-host with the existing local Workflow
world on a persistent volume, Postgres, compatible model endpoint, and
Docker/just-bash Sandbox backend. See [portability](portability.md).

## Verification

`tests/alliance.test.ts` covers workspace isolation, evidence validation,
content-addressed retries, input bounds, reserved records, call order, draft
status, failure behavior, and source-level approval/retry wiring. Model output
quality, deployed Workflow recovery, live Postgres RLS, and real user approvals
require integration checks; passing unit tests do not establish them.

References: [durable agent architecture](https://vercel.com/kb/guide/durable-ai-agents),
[eve dynamic instructions](https://eve.dev/docs/instructions),
[eve memory isolation](https://eve.dev/docs/memory).
