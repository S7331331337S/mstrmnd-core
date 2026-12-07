# Labs: Steerable Agent Run (`/labs/steer`) — preview only

Source: https://x.com/aisdk/status/2128583464454942855 (AI SDK steering (experimental)).

An agent drafts a 5-section proposal outline, one section per step. While it runs,
the visitor can **steer** it (lands at the next step boundary and changes every
section not yet written) or **queue** a follow-up (runs after the current section, in the same run). A timeline marks the step each message landed in.

## Step 0: the API in the pinned `ai`

`mstrmnd-os` resolves `ai@7.1.0` (lockfile). Steering is
`experimental_createSteering` — the type definitions are identical in
7.0.181 and 7.1.0 (`region src/generate-text/steering.d.ts`, 134 lines,
`diff` clean), so the rebuild is not about a new steering API. It is about
using the SDK's loop instead of hand-rolling one around it:

- `experimental_createSteering(): Steering`, passed as `streamText({ experimental_steering })`
- `Steering.steer(message, { id?, interrupt? }): Promise<SteeringOutcome>` — next step boundary
- A queued follow-up is delivered with `steer()` at the next step boundary, so it runs right after the current section rather than after the whole outline. (The SDK's native `queue()` waits for the current task to finish — here that is the wrap-up, too late for this demo — so it is deliberately not used.)
- `SteeringOutcome` = `delivered` (with `stepNumber`) | `not-delivered` (with `reason`)
- stream part `{ type: "steering-message", id, message, stepNumber }`, emitted before that step's output
- 7.1 opt-in the rebuild uses: `toolCallConcurrency: 1` (the tools are sequential by design: one section per step, one call at a time). `maxRetries: 2` still covers retryable provider errors (a 429 honors `retry-after`); there is no `streamRetries` option in the installed SDK.
- One `streamText` call runs the whole phase sequence through the SDK-native `prepareStep` loop. The only hand-rolled loop left retries a step whose forced tool was missed (at most twice, with a nudge). The post-run revise is the same run in revise mode, not a second engine — `startReviseFollowUp` is a thin wrapper over `startRun`.

Runtime proof: `tests/labs-steer.test.ts` drives the real `streamText` with
`MockLanguageModelV4` and asserts that a steer sent during step 1 is absent from
the model's step-1 prompt and present from step 2, and that a queued message
lands in the step after the current section, in one run.

## Guard rails

- Flag `labs-steer` (Flags SDK): on in preview/dev, **always off in production** (page and API 404).
- `proxy.ts` exempts only `/labs/steer` and `/api/labs/steer` from sign-in, and only when `VERCEL_ENV !== "production"`.
- In-memory daily cap (40 runs globally, 20 per client per instance), checked before any model call; 429 + `Retry-After`.
- Per run: 3 steers, 2 queued follow-ups, 12 model steps, 700 output tokens per step, 170 s timeout (route maxDuration 180 s, enough for five sections plus a follow-up, Assumptions, and wrap-up).
- Model: `openai/gpt-4.1` (slug from the AI Gateway public models list) via the project's OIDC token. `anthropic/claude-sonnet-4.5` is the correct dotted slug and reached the gateway with no fallback, but this project completed 0 tokens on it, so it is not used here. No Gateway fallback list — a bad slug fails instead of silently switching. Each run records the model id the gateway actually served; a mismatch stops the run. Gemini stays out. No API key, no new env.
- If a step misses its forced tool, that step is retried at most twice with a short corrective nudge. A retry cannot rewrite an accepted section index or emit a second pin for the same message. After two misses the run stops with a step-specific error, not a generic drop.
- Each model call uses the SDK's `maxRetries` of 2 so a 429 honors `retry-after` (0–60s) plus exponential backoff. During the 2026-12-04 gpt-4.1 acceptance window (20:08–20:33 UTC) the gateway logged 166×200 and 28×429, and no 5xx; `AI_RetryError` was rate limiting, not a timeout or a 5xx. 5xx would be reported as provider instability, not hidden by pacing.
- When provider retries run out, the page shows "Provider error, try again.", keeps the sections already written, marks the run failed (never Finished), and offers a Retry button.
- No database reads or writes. No sign-in. The brief, steers and model output are never logged
  (the SDK's default `onError`, which prints full errors, is replaced with a no-op; logs are an error class name, the served model id, and a redacted provider line with status, retry-after, and x-ratelimit-* headers).

## Cross-instance steering

The run streams from one function invocation; a steer is a separate request.
The page sends `x-vercel-affinity-id: labs-steer-<runId>` on both so Vercel can
route them to the same instance (direct delivery). If a steer still lands
elsewhere, it is parked in the Vercel Runtime Cache under the run id and
sequence number (TTL 120 s, deleted on pickup) and the run polls for it.

If a steer lands after some sections are already written, those earlier sections
are tagged "written before steer". An **Update earlier sections** button rewrites
just those sections against the steered brief — in the same run when it is still
live (an internal steer, not counted against the visitor's 3), or as a small
follow-up call that counts against the daily cap if the run has already finished.

The system prompt forbids inventing metrics, percentages, prices or dates the
visitor did not give, and forbids asking clarifying questions mid-run. The model
must make a reasonable assumption, mark guesses inline as `[TBD]` (or
`[target TBD]` for a missing figure), keep writing, and list every assumption
under **Assumptions** at the end. `write_section` is required on every step
until all planned sections are written, so the model cannot slip into prose
instead. There is one wrap-up sentence after Assumptions, as the final step, written with write_wrapup so the model never has to answer in prose without tools.


A missed steer (expired or never picked up) is shown in the feed and on the
timeline. Preview-only test hooks (`x-labs-steer-force-relay` and
`x-labs-steer-force-missed`, disabled when `VERCEL_ENV` is production) can force
the cross-instance relay path or the missed state so we can prove delivery.

