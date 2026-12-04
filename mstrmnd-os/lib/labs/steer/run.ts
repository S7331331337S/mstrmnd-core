import {
  experimental_createSteering as createSteering,
  isStepCount,
  parsePartialJson,
  streamText,
  tool,
  ToolChoiceViolationError,
  type LanguageModel,
} from "ai";
import { z } from "zod";
import { LIMITS, PROVIDER_ERROR_MESSAGE, TIME_BUDGET_MESSAGE, acceptWrite, guardWriteIndex, sameServedModel, type DeliveryVia, type MessageKind, type StepPhase, type SteerEvent } from "./protocol";
import { describeProviderError, isProviderRetryError } from "./provider-error";
import { localRuns, type DeliverResult, type LiveRun, type Relay } from "./relay";

/**
 * One steerable agent run, streamed as NDJSON.
 *
 * The agent writes a proposal outline one section per step, through a
 * `write_section` tool, required on every step until the planned sections
 * are written, so the model cannot answer in prose mid-outline. A steer or
 * a queued follow-up lands at the next step boundary (after the current
 * section). The run then continues: remaining sections, then one Assumptions
 * list, then exactly one wrap-up sentence.
 *
 * PRIVACY: nothing here logs the brief, steer text, or model output. Logs
 * are an error class name, the served model id, and a redacted provider
 * line (status, retry-after, x-ratelimit-*), never request bodies or secrets.
 */

export type RunOptions = {
  runId: string;
  brief: string;
  model: LanguageModel;
  modelId: string;
  remainingToday: number;
  /** Pause after each section, so there is a visible window to steer. */
  paceMs?: number;
  /** How often to check the relay for messages that hit another instance. */
  relayPollMs?: number;
  relay?: Relay;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  logError?: (kind: string) => void;
  logServed?: (model: string) => void;
  /** Redacted provider status line (status, retry-after, x-ratelimit-*). */
  logProvider?: (detail: string) => void;
  /** SDK retries per model call. Default 2, so retry-after (0–60s) is honored. */
  maxRetries?: number;
  /** Preview-only: after the first accepted section, fail as a provider error. */
  forceProviderError?: boolean;
  /** Extra model options. The labs route does not pass a Gateway fallback list. */
  providerOptions?: Record<string, Record<string, unknown>>;
};

export const INSTRUCTIONS = `You are MSTRMND's proposal agent. Draft a client proposal outline for the brief.
Write exactly one section per write_section call, in order, ${LIMITS.sections} sections in total. Never write more than ${LIMITS.sections} outline sections, and never reuse a section title.
Each section has a short title (max 6 words) and 2 to 4 concrete bullet points (max 18 words each). No filler.
The user may send a new instruction while you work. Apply a steer to every section you have not written yet, and make the change obvious in the next section.
A queued follow-up is extra work to do in the step after the current section, then you resume the outline. Do not treat a queued follow-up as a change of topic.
Do not rewrite a section you already wrote unless you are asked to, in which case call revise_section for that section only.
Never ask the user questions, mid-run or at the end. If something is unclear, make a reasonable assumption, keep writing the requested section, and mark the guess inline as [TBD] (use [target TBD] for a missing figure). List every assumption at the end by calling write_assumptions once, after all sections and before the wrap-up sentence.
Never invent metrics, percentages, prices, dates or other figures unless the user stated them. If a number is needed and was not given, write a placeholder like [target TBD].`;

const WRAP_UP = `All ${LIMITS.sections} sections are written. Call write_wrapup once with exactly one short sentence that sums up the outline. Do not ask questions and do not write more sections.`;

const ASSUMPTIONS_HINT = `Call write_assumptions once now, listing every assumption you marked as [TBD] or otherwise made. If you made none, pass an empty list. Then stop; the wrap-up is the next step.`;

const QUEUE_HINT = `A queued follow-up is due now, immediately after the section you just finished. Call do_followup once with the follow-up text. Do not write or revise outline sections in this step, and do not ask questions. After this step you will continue any remaining sections.`;

const REVISE_HINT = `Rewrite each earlier section that was written before the user's latest instruction, so it matches that instruction. Call revise_section once for each of those sections, in order, using the existing 1-based index. Do not add new sections, do not skip any, and do not ask questions. Never invent figures; use [TBD] or [target TBD] when a number was not given.`;

const REVISE_STEER = "Please revise each section you wrote before my last instruction so it matches that instruction. Call revise_section once per earlier section, in order. Do not add new sections.";

const sectionInput = z.object({
  title: z.string().max(80),
  points: z.array(z.string().max(240)).min(1).max(5),
});

const reviseInput = sectionInput.extend({
  index: z.number().int().min(1).max(LIMITS.maxSections),
});

const asSection = (v: unknown) => {
  const o = (typeof v === "object" && v !== null ? v : {}) as { title?: unknown; points?: unknown; index?: unknown };
  return {
    title: typeof o.title === "string" ? o.title.slice(0, 80) : "",
    points: Array.isArray(o.points) ? o.points.filter((p): p is string => typeof p === "string").slice(0, 5) : [],
    index: typeof o.index === "number" && Number.isFinite(o.index) ? Math.trunc(o.index) : undefined,
  };
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

const assumptionsInput = z.object({
  items: z.preprocess((v) => {
    const list = Array.isArray(v) ? v : v == null ? [] : [v];
    return list
      .map((x) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : ""))
      .map((t) => t.trim().slice(0, 240))
      .filter(Boolean)
      .slice(0, 8);
  }, z.array(z.string())),
});

const followupInput = z.object({
  text: z.string().max(2000),
});

const sectionTools = (
  paceMs: number,
  signal: AbortSignal,
  onWrite: (title: string, toolCallId?: string) => { ok: true } | { ok: false; reason: "cap" | "duplicate" },
) => ({
  write_section: tool({
    description: "Write the next section of the proposal outline. Title must be new; do not repeat a section you already wrote.",
    inputSchema: sectionInput,
    execute: async ({ title }, { toolCallId }) => {
      await sleep(paceMs, signal);
      return onWrite(title, toolCallId);
    },
  }),
  do_followup: tool({
    description: "Write the queued follow-up work as plain text (for example a short email or list). Do not write an outline section.",
    inputSchema: followupInput,
    execute: async () => {
      await sleep(paceMs, signal);
      return { ok: true };
    },
  }),
  revise_section: tool({
    description: "Rewrite one section that was written before the latest steer, so it matches that instruction. index is the 1-based section number.",
    inputSchema: reviseInput,
    execute: async ({ index }) => {
      await sleep(paceMs, signal);
      return { ok: true, revised: index };
    },
  }),
  write_assumptions: tool({
    description: "List every assumption made during the outline. Call once after all sections, before the wrap-up sentence. Pass an empty list if you made none.",
    inputSchema: assumptionsInput,
    execute: async () => {
      await sleep(Math.min(paceMs, 400), signal);
      return { ok: true };
    },
  }),
  write_wrapup: tool({
    description: "Write the single closing sentence of the run. Call once after write_assumptions. Do not ask a question.",
    inputSchema: followupInput,
    execute: async () => {
      await sleep(Math.min(paceMs, 400), signal);
      return { ok: true };
    },
  }),
});

export function startRun(o: RunOptions): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let steering = createSteering();
  const abort = new AbortController();
  const signals = [abort.signal, AbortSignal.timeout(o.timeoutMs ?? 170_000)];
  if (o.abortSignal) signals.push(o.abortSignal);
  const signal = AbortSignal.any(signals);
  const paceMs = o.paceMs ?? 1500;

  let closed = false;
  let ended = false;
  let step = -1;
  let sectionCount = 0;
  let nextSeq = 1;
  const kinds = new Map<string, MessageKind>();
  const texts = new Map<string, string>();
  const landed = new Set<string>();
  const missedIds = new Set<string>();
  const counts = { steer: 0, queue: 0 };
  let staleUntil = -1;
  let reviseQueue: number[] = [];
  let revising = false;
  let pendingQueueWork = false;
  let assumptionsDone = false;
  let nextPhase: StepPhase = "section";
  const vias = new Map<string, DeliveryVia>();
  let stepOffset = 0;
  const landAt = (n: number) => stepOffset + n;
  const acceptedTitles: string[] = [];
  const acceptedIds = new Set<string>();
  const ensureAccepted = (title: string, toolCallId?: string) => {
    if (toolCallId && acceptedIds.has(toolCallId)) return { ok: true as const, title: title.trim() };
    const verdict = acceptWrite(title, acceptedTitles);
    if (verdict.ok) {
      acceptedTitles.push(verdict.title);
      sectionCount = acceptedTitles.length;
      if (toolCallId) acceptedIds.add(toolCallId);
    }
    return verdict;
  };


  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const emit = (e: SteerEvent) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
    } catch {
      closed = true;
    }
  };
  const markLanded = (id: string, at: number) => {
    const kind = kinds.get(id);
    if (!kind || landed.has(id)) return;
    landed.add(id);
    emit({ t: "landed", id, kind, step: landAt(at), via: vias.get(id) ?? "direct" });
    if (kind === "steer" && sectionCount > 0) {
      staleUntil = sectionCount - 1;
      emit({ t: "stale", steerId: id, upToIndex: staleUntil });
    }
  };

  const onSteerOutcome = (
    id: string,
    kind: MessageKind,
    outcome: { type: string; stepNumber?: number; reason?: string },
  ) => {
    if (outcome.type === "delivered") {
      markLanded(id, outcome.stepNumber ?? 0);
      return;
    }
    // A generation we are retrying is not a miss; resteerPending will try again.
    if (!ended && (outcome.reason === "error" || outcome.reason === "aborted")) return;
    if (landed.has(id) || missedIds.has(id)) return;
    missedIds.add(id);
    emit({ t: "missed", id, kind, reason: outcome.reason ?? "expired", via: vias.get(id) ?? "direct" });
  };

  const flushMissed = (reason: string) => {
    for (const [id, kind] of kinds) {
      if (landed.has(id) || missedIds.has(id)) continue;
      missedIds.add(id);
      emit({ t: "missed", id, kind, reason, via: vias.get(id) ?? "direct" });
    }
  };

  const accept = (msg: { id: string; seq: number; kind: MessageKind; via?: DeliveryVia }, limitCheck: boolean): DeliverResult | "go" => {
    if (ended) return "ended";
    if (kinds.has(msg.id) || msg.seq < nextSeq) return "duplicate";
    if (limitCheck) {
      const limit = msg.kind === "steer" ? LIMITS.steersPerRun : LIMITS.queuedPerRun;
      if (counts[msg.kind] >= limit) return "limit";
      counts[msg.kind] += 1;
    }
    nextSeq = Math.max(nextSeq, msg.seq + 1);
    kinds.set(msg.id, msg.kind);
    if (msg.via) vias.set(msg.id, msg.via);
    else if (!vias.has(msg.id)) vias.set(msg.id, "direct");
    emit({ t: "received", id: msg.id, kind: msg.kind, step: Math.max(0, step), via: vias.get(msg.id) ?? "direct" });
    return "go";
  };

  const live: LiveRun = {
    deliver(msg): DeliverResult {
      if (!msg.via) msg.via = "direct";
      const r = accept(msg, true);
      if (r !== "go") return r;
      texts.set(msg.id, msg.text);
      if (msg.kind === "queue") pendingQueueWork = true;
      // Both land at the next step boundary so a queued follow-up runs
      // right after the current section, not after the whole outline.
      const send = steering.steer(msg.text, { id: msg.id });
      void send.then((outcome) => onSteerOutcome(msg.id, msg.kind, outcome));
      return "ok";
    },
    miss(msg, reason = "expired"): DeliverResult {
      if (!msg.via) msg.via = "direct";
      const r = accept(msg, true);
      if (r !== "go") return r;
      missedIds.add(msg.id);
      emit({ t: "missed", id: msg.id, kind: msg.kind, reason, via: vias.get(msg.id) ?? "direct" });
      return "ok";
    },
    requestRevise() {
      if (ended) return "ended";
      if (revising || reviseQueue.length > 0) return "busy";
      if (staleUntil < 0) return "none";
      reviseQueue = Array.from({ length: staleUntil + 1 }, (_, i) => i);
      revising = true;
      emit({ t: "revising", indices: [...reviseQueue] });
      const id = `rev${Date.now().toString(36)}`.slice(0, 40);
      void steering.steer(REVISE_STEER, { id });
      return "ok";
    },
  };

  const run = async () => {
    localRuns.set(o.runId, live);
    let poll: ReturnType<typeof setInterval> | undefined;
    try {
      if (o.relay) {
        await o.relay.markAlive(o.runId).catch(() => undefined);
        let polling = false;
        poll = setInterval(() => {
          if (polling || ended || !o.relay) return;
          polling = true;
          const seq = nextSeq;
          o.relay
            .take(o.runId, seq)
            .then((m) => {
              if (m) live.deliver({ ...m, seq, via: "relay" });
            })
            .catch(() => undefined)
            .finally(() => (polling = false));
        }, o.relayPollMs ?? 400);
      }

      emit({ t: "run", runId: o.runId, model: o.modelId, remainingToday: o.remainingToday });

      let retries = 0;
      let retriesThisStep = 0;
      let retryAt = -1;
      let reuseStep = false;
      let complete = false;
      let wrapupDone = false;
      let providerFailed = false;
      let servedModel: string | undefined;
      let servedLogged = false;

      const noteServed = (id: string | undefined) => {
        if (!id) return;
        if (servedModel && !sameServedModel(servedModel, id) && !sameServedModel(o.modelId, id)) {
          throw new Error(`The gateway served ${id}, not the requested ${o.modelId}, and the run stopped.`);
        }
        if (!sameServedModel(o.modelId, id)) {
          const err = new Error(`The gateway served ${id}, not the requested ${o.modelId}, and the run stopped.`);
          err.name = "ServedModelMismatch";
          throw err;
        }
        servedModel = id;
        if (!servedLogged) {
          servedLogged = true;
          o.logServed?.(id);
          emit({ t: "served", model: id });
        }
      };

      const finishOk = () => wrapupDone && acceptedTitles.length >= LIMITS.sections;
      const timeBudgetHit = () => signal.aborted && !abort.signal.aborted;
      const emitDone = () => emit({ t: "done", steps: step + 1, sections: acceptedTitles.length, retries, model: servedModel });
      const emitTimeBudget = () => {
        ended = true;
        flushMissed("aborted");
        emit({ t: "error", message: TIME_BUDGET_MESSAGE });
      };
      const emitProviderError = (err?: unknown) => {
        ended = true;
        providerFailed = true;
        flushMissed("error");
        if (err !== undefined) o.logProvider?.(describeProviderError(err));
        emit({ t: "error", message: PROVIDER_ERROR_MESSAGE });
      };

      const isViolation = (err: unknown) =>
        ToolChoiceViolationError.isInstance(err) || (err instanceof Error && err.name === "AI_ToolChoiceViolationError");

      const continuationPrompt = () => {
        if (!acceptedTitles.length) return o.brief;
        const listed = acceptedTitles.map((t, i) => `${i + 1}. ${t}`).join("\n");
        return `${o.brief}\n\nAlready written (do not rewrite or repeat these titles):\n${listed}`;
      };

      const nudge = () =>
        retriesThisStep > 0
          ? "The previous attempt did not call the required tool. Call that tool now. Do not answer in prose."
          : "";

      const resteerPending = () => {
        for (const [id, kind] of kinds) {
          if (landed.has(id) || missedIds.has(id)) continue;
          const text = texts.get(id);
          if (!text) continue;
          if (kind === "queue") pendingQueueWork = true;
          void steering.steer(text, { id }).then((outcome) => onSteerOutcome(id, kind, outcome));
        }
      };

      while (!complete && !closed && !signal.aborted) {
      const genPace = retriesThisStep > 0 ? Math.min(paceMs, 200) : paceMs;
      const hint = nudge();
      const result = streamText({
        model: o.model,
        instructions: hint ? `${INSTRUCTIONS}\n${hint}` : INSTRUCTIONS,
        prompt: continuationPrompt(),
        tools: sectionTools(genPace, signal, (title) => ensureAccepted(title)),
        prepareStep: () => {
          const extra = hint ? `\n${hint}` : "";
          if (pendingQueueWork) {
            nextPhase = "followup";
            return { toolChoice: { type: "tool" as const, toolName: "do_followup" }, instructions: `${INSTRUCTIONS}\n${QUEUE_HINT}${extra}` };
          }
          if (reviseQueue.length > 0) {
            nextPhase = "revise";
            return { toolChoice: { type: "tool" as const, toolName: "revise_section" }, instructions: `${INSTRUCTIONS}\n${REVISE_HINT}${extra}` };
          }
          if (acceptedTitles.length < LIMITS.sections) {
            nextPhase = "section";
            return { toolChoice: { type: "tool" as const, toolName: "write_section" }, ...(extra ? { instructions: `${INSTRUCTIONS}\n${extra}` } : {}) };
          }
          if (!assumptionsDone) {
            nextPhase = "assumptions";
            return { toolChoice: { type: "tool" as const, toolName: "write_assumptions" }, instructions: `${INSTRUCTIONS}\n${ASSUMPTIONS_HINT}${extra}` };
          }
          nextPhase = "wrapup";
          return { toolChoice: { type: "tool" as const, toolName: "write_wrapup" }, instructions: `${INSTRUCTIONS}\n${WRAP_UP}${extra}` };
        },
        stopWhen: [
          isStepCount(LIMITS.maxSteps),
          ({ steps }) => {
            const last = steps.at(-1);
            // Stop only after write_wrapup has completed. Keeping a tool active
            // avoids providers rejecting the step because the history still
            // contains tool results and toolChoice none would strip tools.
            return (
              assumptionsDone &&
              acceptedTitles.length >= LIMITS.sections &&
              !!last?.toolCalls.some((c) => c.toolName === "write_wrapup")
            );
          },
        ],
        maxOutputTokens: 700,
        // 2 (SDK default) so a 429 honors retry-after (0–60s) plus backoff.
        maxRetries: o.maxRetries ?? 2,
        abortSignal: signal,
        experimental_steering: steering,
        // The SDK's default onError prints the full error, which can echo the
        // prompt. Errors still arrive as an `error` stream part, handled below.
        onError: () => undefined,
        providerOptions: o.providerOptions as never,
      });

      try {
      type Open = { index: number; text: string; revised: boolean };
      const inputs = new Map<string, Open>();
      const followupBuf = new Map<string, string>();
      const followupEmitted = new Map<string, number>();
      const openWrite = (id: string): Open => {
        let s = inputs.get(id);
        if (!s) {
          s = { index: acceptedTitles.length, text: "", revised: false };
          inputs.set(id, s);
        }
        return s;
      };
      const openRevise = (id: string, index: number): Open => {
        let s = inputs.get(id);
        if (!s) {
          s = { index, text: "", revised: true };
          inputs.set(id, s);
        } else if (index >= 0) {
          s.index = index;
        }
        return s;
      };

      for await (const part of result.fullStream) {
        switch (part.type) {
          case "start-step":
            if (reuseStep) reuseStep = false;
            else step += 1;
            emit({ t: "step", step, phase: nextPhase });
            break;
          case "finish-step": {
            const meta = part.providerMetadata?.gateway as Record<string, unknown> | undefined;
            const fromGw = meta && (typeof meta.model === "string" ? meta.model : typeof meta.modelId === "string" ? meta.modelId : undefined);
            noteServed(part.response.modelId || fromGw);
            break;
          }
          case "steering-message":
            markLanded(part.id, part.stepNumber);
            break;
          case "tool-input-start":
            if (part.toolName === "write_section") {
              if (acceptedTitles.length >= LIMITS.sections) break;
              const s = openWrite(part.id);
              emit({ t: "section", step, index: s.index, title: "", points: [], done: false });
            } else if (part.toolName === "do_followup" || part.toolName === "write_wrapup") {
              emit({ t: "text", step, delta: "" });
            } else if (part.toolName === "revise_section") {
              const s = openRevise(part.id, reviseQueue[0] ?? 0);
              emit({ t: "section", step, index: s.index, title: "", points: [], done: false, revised: true });
            }
            break;
          case "tool-input-delta": {
            const s = inputs.get(part.id);
            if (!s) {
              if (part.delta) {
                const { value } = await parsePartialJson((followupBuf.get(part.id) ?? "") + part.delta);
                followupBuf.set(part.id, (followupBuf.get(part.id) ?? "") + part.delta);
                const text = value && typeof value === "object" && "text" in value && typeof (value as { text?: unknown }).text === "string" ? (value as { text: string }).text : "";
                if (text) emit({ t: "text", step, delta: text.slice(followupEmitted.get(part.id) ?? 0) });
                followupEmitted.set(part.id, text.length);
              }
              break;
            }
            s.text += part.delta;
            const { value } = await parsePartialJson(s.text);
            const parsed = asSection(value);
            if (s.revised && parsed.index && parsed.index >= 1) s.index = parsed.index - 1;
            emit({ t: "section", step, index: s.index, title: parsed.title, points: parsed.points, done: false, revised: s.revised || undefined });
            break;
          }
          case "tool-call":
            if (part.toolName === "do_followup" || part.toolName === "write_wrapup") {
              if (part.toolName === "do_followup") pendingQueueWork = false;
              if (part.toolName === "write_wrapup") wrapupDone = true;
              const text = typeof (part.input as { text?: unknown })?.text === "string" ? (part.input as { text: string }).text : "";
              const already = followupEmitted.get(part.toolCallId) ?? 0;
              if (text.slice(already)) emit({ t: "text", step, delta: text.slice(already) });
              followupEmitted.set(part.toolCallId, text.length);
            } else if (part.toolName === "write_section") {
              const s = openWrite(part.toolCallId);
              const parsed = asSection(part.input);
              const verdict =
                guardWriteIndex(s.index, acceptedTitles.length) || (part.toolCallId && acceptedIds.has(part.toolCallId))
                  ? ensureAccepted(parsed.title, part.toolCallId)
                  : { ok: false as const, reason: "duplicate" as const };
              if (!verdict.ok) {
                emit({ t: "section", step, index: s.index, title: parsed.title, points: parsed.points, done: false, discarded: true });
              } else {
                emit({ t: "section", step, index: s.index, title: verdict.title, points: parsed.points, done: true });
                if (o.forceProviderError && acceptedTitles.length >= 1) {
                  emitProviderError();
                }
              }
            } else if (part.toolName === "write_assumptions") {
              const raw = (part.input ?? {}) as { items?: unknown };
              const items = Array.isArray(raw.items)
                ? raw.items.filter((x): x is string => typeof x === "string").slice(0, 8)
                : [];
              if (acceptedTitles.length >= LIMITS.sections) {
                assumptionsDone = true;
                emit({ t: "assumptions", step, items });
              }
            } else if (part.toolName === "revise_section") {
              const parsed = asSection(part.input);
              const index = parsed.index && parsed.index >= 1 ? parsed.index - 1 : (inputs.get(part.toolCallId)?.index ?? 0);
              openRevise(part.toolCallId, index);
              reviseQueue = reviseQueue.filter((i) => i !== index);
              if (reviseQueue.length === 0) {
                revising = false;
                staleUntil = -1;
              }
              emit({ t: "section", step, index, title: parsed.title, points: parsed.points, done: true, revised: true });
            }
            break;
          case "text-delta":
            if (part.text) emit({ t: "text", step, delta: part.text });
            break;
          case "error":
            throw part.error;
        }
        if (providerFailed) break;
      }
      if (providerFailed) {
        complete = true;
      } else if (finishOk()) emitDone();
        else if (timeBudgetHit()) emitTimeBudget();
        else {
          ended = true;
          flushMissed(signal.aborted ? "aborted" : "error");
          emit({
            t: "error",
            message: timeBudgetHit() || signal.aborted
              ? TIME_BUDGET_MESSAGE
              : "The agent stopped unexpectedly. Try again in a moment.",
          });
        }
        complete = true;
      } catch (e) {
        const clientGone = abort.signal.aborted || (o.abortSignal?.aborted ?? false);
        const mismatch = e instanceof Error && e.name === "ServedModelMismatch";
        if (timeBudgetHit() && !finishOk()) {
          emitTimeBudget();
          complete = true;
        } else if (!clientGone && finishOk()) {
          emitDone();
          complete = true;
        } else if (!clientGone && isViolation(e)) {
          const at = Math.max(0, step);
          if (retryAt !== at) {
            retryAt = at;
            retriesThisStep = 0;
          }
          if (retriesThisStep < LIMITS.toolRetries) {
            retriesThisStep += 1;
            retries += 1;
            reuseStep = true;
            stepOffset = Math.max(0, step);
            emit({ t: "section", step: at, index: acceptedTitles.length, title: "", points: [], done: false, discarded: true });
            steering = createSteering();
            resteerPending();
            continue;
          }
          o.logError?.(e instanceof Error ? e.name : "UnknownError");
          ended = true;
          flushMissed("error");
          emit({
            t: "error",
            message: `The agent skipped the required tool at step ${at + 1} after ${LIMITS.toolRetries} retries, and the run stopped.`,
          });
          complete = true;
        } else if (!clientGone && mismatch) {
          o.logError?.(e instanceof Error ? e.name : "ServedModelMismatch");
          ended = true;
          flushMissed("error");
          emit({ t: "error", message: e instanceof Error ? e.message : "The gateway served a different model, and the run stopped." });
          complete = true;
        } else if (!clientGone && isProviderRetryError(e)) {
          o.logError?.(e instanceof Error ? e.name : "UnknownError");
          emitProviderError(e);
          complete = true;
        } else if (!clientGone) {
          o.logError?.(e instanceof Error ? e.name : "UnknownError");
          ended = true;
          flushMissed(signal.aborted ? "aborted" : "error");
          emit({
            t: "error",
            message: signal.aborted || timeBudgetHit() ? TIME_BUDGET_MESSAGE : "The agent stopped unexpectedly. Try again in a moment.",
          });
          complete = true;
        } else if (timeBudgetHit() && !finishOk()) {
          emitTimeBudget();
          complete = true;
        } else {
          complete = true;
        }
      }
      } // generation loop
    } finally {
      ended = true;
      if (poll) clearInterval(poll);
      localRuns.delete(o.runId);
      await o.relay?.end(o.runId).catch(() => undefined);
      if (!closed) {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    }
  };

  return new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      void run();
    },
    cancel() {
      closed = true;
      abort.abort();
    },
  });
}

export type ReviseFollowUp = {
  runId: string;
  brief: string;
  steer: string;
  sections: Array<{ index: number; title: string; points: string[] }>;
  model: LanguageModel;
  modelId: string;
  remainingToday: number;
  paceMs?: number;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  logError?: (kind: string) => void;
  logServed?: (model: string) => void;
  logProvider?: (detail: string) => void;
  maxRetries?: number;
  providerOptions?: Record<string, Record<string, unknown>>;
};

/**
 * A short follow-up call, used when the original run has already finished.
 * Rewrites only the earlier sections against the steered brief. Counts as a
 * new cap unit at the handler, not here.
 */
export function startReviseFollowUp(o: ReviseFollowUp): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const signals = [abort.signal, AbortSignal.timeout(o.timeoutMs ?? 40_000)];
  if (o.abortSignal) signals.push(o.abortSignal);
  const signal = AbortSignal.any(signals);
  const paceMs = o.paceMs ?? 800;
  const pending = o.sections.map((s) => s.index).filter((i) => i >= 0);
  const listed = o.sections
    .map((s) => `Section ${s.index + 1}: ${s.title}\n${s.points.map((p) => `- ${p}`).join("\n")}`)
    .join("\n\n");

  let closed = false;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const emit = (e: SteerEvent) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
    } catch {
      closed = true;
    }
  };

  const run = async () => {
    let step = -1;
    try {
      emit({ t: "run", runId: o.runId, model: o.modelId, remainingToday: o.remainingToday });
      emit({ t: "revising", indices: [...pending] });
      const result = streamText({
        model: o.model,
        instructions: `${INSTRUCTIONS}\n${REVISE_HINT}`,
        prompt: `Brief:\n${o.brief}\n\nLatest instruction:\n${o.steer}\n\nRewrite every section below so it matches the latest instruction. Call revise_section once for each, using the given index.\n\n${listed}`,
        tools: sectionTools(paceMs, signal, () => ({ ok: true })),
        prepareStep: () =>
          pending.length > 0
            ? { toolChoice: { type: "tool" as const, toolName: "revise_section" } }
            : { toolChoice: "none" as const },
        stopWhen: isStepCount(Math.max(pending.length + 1, 2)),
        maxOutputTokens: 700,
        maxRetries: o.maxRetries ?? 2,
        abortSignal: signal,
        onError: () => undefined,
        providerOptions: o.providerOptions as never,
      });

      const inputs = new Map<string, { index: number; text: string }>();
      for await (const part of result.fullStream) {
        switch (part.type) {
          case "start-step":
            step += 1;
            emit({ t: "step", step, phase: "revise" });
            break;
          case "tool-input-start":
            if (part.toolName === "revise_section") {
              inputs.set(part.id, { index: pending[0] ?? 0, text: "" });
              emit({ t: "section", step, index: pending[0] ?? 0, title: "", points: [], done: false, revised: true });
            }
            break;
          case "tool-input-delta": {
            const s = inputs.get(part.id);
            if (!s) break;
            s.text += part.delta;
            const parsed = asSection((await parsePartialJson(s.text)).value);
            if (parsed.index && parsed.index >= 1) s.index = parsed.index - 1;
            emit({ t: "section", step, index: s.index, title: parsed.title, points: parsed.points, done: false, revised: true });
            break;
          }
          case "tool-call":
            if (part.toolName === "revise_section") {
              const parsed = asSection(part.input);
              const index = parsed.index && parsed.index >= 1 ? parsed.index - 1 : (inputs.get(part.toolCallId)?.index ?? 0);
              pending.splice(pending.indexOf(index), 1);
              emit({ t: "section", step, index, title: parsed.title, points: parsed.points, done: true, revised: true });
            }
            break;
          case "error":
            throw part.error;
        }
      }
      emit({ t: "done", steps: step + 1, sections: o.sections.length });
    } catch (e) {
      const clientGone = abort.signal.aborted || (o.abortSignal?.aborted ?? false);
      if (!clientGone) {
        o.logError?.(e instanceof Error ? e.name : "UnknownError");
        if (isProviderRetryError(e)) o.logProvider?.(describeProviderError(e));
        emit({
          t: "error",
          message: signal.aborted
            ? "The update took too long and was stopped. Try again."
            : isProviderRetryError(e)
              ? PROVIDER_ERROR_MESSAGE
              : "Couldn't update the earlier sections. Try again in a moment.",
        });
      }
    } finally {
      if (!closed) {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    }
  };

  return new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      void run();
    },
    cancel() {
      closed = true;
      abort.abort();
    },
  });
}
