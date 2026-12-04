# Labs: Brief-to-Proposal Extractor

Route `/labs/brief-extractor`, API `/api/labs/extract`. A Labs prototype: drop a client brief (PDF, PNG/JPG, text file or pasted text) and get a one-page proposal skeleton with Copy JSON and Export Markdown.

## Flag and access

- Flag `labs-brief-extractor` (Flags SDK, `mstrmnd-os/lib/labs/flag.ts`, decision in `flag-decision.ts`). **On in preview and local dev, off in production, with no override in production.** When off, the page and API return 404. `MSTRMND_LABS_BRIEF_EXTRACTOR=0` turns it off in a preview.
- `proxy.ts` lets exactly `/labs/brief-extractor`, `/api/labs/extract` and `/samples/labs-brief-*` through without a sign-in, **only when `VERCEL_ENV` is not `production`** (`lib/labs/labs-paths.ts`). In production those paths stay behind the normal sign-in redirect.

## Model

`scaledown/extract-1` (override with the optional `LABS_EXTRACT_MODEL`). It is an **extraction** model, so the call is `experimental_extract` from `ai` (7.0.176+) through `gateway.extractionModel(id)`, not `generateObject`. It supports `text` fields and `list` of `text` only, and takes text, images and PDFs as the `state`. So `budget` is extracted as text and parsed into `{min, max, currency}` in `lib/labs/brief-schema.ts`. Auth is the project's Vercel OIDC token through the AI Gateway provider. This feature adds no key and no env var. Docs: https://vercel.com/docs/ai-gateway/modalities/extraction

## Daily cap (no database)

Preview deployments of core share the production user database, so this feature never touches any database. The cap (`lib/labs/daily-cap.ts`) is two counters per UTC day, global (default 40, `LABS_EXTRACT_DAILY_CAP`) and per client (default 8, `LABS_EXTRACT_CLIENT_CAP`; client = SHA-256 of IP + date, truncated, IP never stored or logged). Each counter lives in instance memory and in the Vercel Runtime Cache (no secret needed); the larger of the two is enforced. Over the cap returns `429` with `Retry-After`, before any model call. Invalid input (wrong type, too big, too short) is rejected earlier and does not count.

Demo-grade limits: Runtime Cache read-then-write is not atomic (a burst can overshoot by a few); each region has its own cache and entries can be evicted early, so worst case is about cap x regions or an early reset; memory counters reset on cold start; a client that changes IP gets a fresh per-client allowance (the global cap bounds spend). It is not a billing control.

## Privacy

Nothing logs the brief, the file name or the model answers. The only server log line is `[labs/extract] failed: <ErrorClassName>`. `tests/labs-extractor.test.ts` audits this.

## Design

Liquid chrome on near-black: monochrome mercury edge and platinum type, OKLCH tokens from the design layer, dark first. A spectrum fringe exists behind the CSS variable `--bx-fringe` and ships at 0.
