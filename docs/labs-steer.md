# Labs: Steerable Agent Run (`/labs/steer`) — preview only

Source: https://x.com/aisdk/status/2128583464454942855 (AI SDK 7.1: steering, queue).

An agent drafts a 5-section proposal outline, one section per step. While it runs,
the visitor can **steer** it (lands at the next step boundary and changes every
section not yet written) or **queue** a follow-up (runs after the outline is
finished, in the same run). A timeline marks the step each message landed in.

## Step 0: the API in the pinned `ai`

`mstrmnd-os` resolves `ai@7.0.181` (lockfile). Its steering API is byte-for-byte
identical to `ai@7.1.0` (`region src/generate-text/steering.d.ts`, 134 lines,
`diff` clean), so no bump was needed:

- `experimental_createSteering(): Steering`, passed as `streamText({ experimental_steering })`
- `Steering.steer(message, { id?, interrupt? }): Promise<SteeringOutcome>` — next step boundary
- `Steering.queue(message, { id? }): Promise<SteeringOutcome>` — after the current task's final answer
- `SteeringOutcome` = `delivered` (with `stepNumber`) | `not-delivered` (with `reason`)
- stream part `{ type: "steering-message", id, message, stepNumber }`, emitted before that step's output

Runtime proof: `tests/labs-steer.test.ts` drives the real `streamText` with
`MockLanguageModelV4` and asserts that a steer sent during step 1 is absent from
the model's step-1 prompt and present from step 2, and that a queued message
reaches the model only after the wrap-up answer (step 6), in one run.

## Guard rails

- Flag `labs-steer` (Flags SDK): on in preview/dev, **always off in production** (page and API 404).
- `proxy.ts` exempts only `/labs/steer` and `/api/labs/steer` from sign-in, and only when `VERCEL_ENV !== "production"`.
- In-memory daily cap (30 runs globally, 6 per client per instance), checked before any model call; 429 + `Retry-After`.
- Per run: 3 steers, 2 queued follow-ups, 10 model steps, 700 output tokens per step, 55 s timeout.
- Model: `google/gemini-2.5-flash` via AI Gateway with the project's OIDC token (fallback `openai/gpt-oss-120b`). No API key, no new env.
- No database reads or writes. No sign-in. The brief, steers and model output are never logged
  (the SDK's default `onError`, which prints full errors, is replaced with a no-op; only an error class name is logged).

## Cross-instance steering

The run streams from one function invocation; a steer is a separate request.
The page sends `x-vercel-affinity-id: labs-steer-<runId>` on both so Vercel can
route them to the same instance (direct delivery). If a steer still lands
elsewhere, it is parked in the Vercel Runtime Cache under the run id and
sequence number (TTL 120 s, deleted on pickup) and the run polls for it.
