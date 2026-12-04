import {
  experimental_createSteering as createSteering,
  isStepCount,
  parsePartialJson,
  streamText,
  tool,
  type LanguageModel,
} from "ai";
import { z } from "zod";
import { LIMITS, type MessageKind, type SteerEvent } from "./protocol";
import { localRuns, type DeliverResult, type LiveRun, type Relay } from "./relay";

/**
 * One steerable agent run, streamed as NDJSON.
 *
 * The agent writes a proposal outline one section per step, through a
 * `write_section` tool. Each step boundary is where AI SDK steering can land:
 * `steering.steer()` adds a message before the next step, and
 * `steering.queue()` adds one after the agent has finished its task (a final
 * answer with no tool calls), so the run continues without restarting.
 *
 * PRIVACY: nothing here logs the brief, steer text, or model output. The only
 * thing ever logged is an error class name.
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
  /** Extra model options (e.g. Gateway fallbacks). */
  providerOptions?: Record<string, Record<string, unknown>>;
};

export const INSTRUCTIONS = `You are MSTRMND's proposal agent. Draft a client proposal outline for the brief.
Write exactly one section per write_section call, in order, ${LIMITS.sections} sections in total.
Each section has a short title (max 6 words) and 2 to 4 concrete bullet points (max 18 words each). No filler.
The user may send a new instruction while you work. Apply it to every section you have not written yet, and make the change obvious in the next section.
Never rewrite or repeat a section you already wrote.`;

const WRAP_UP = `All ${LIMITS.sections} sections are written. If the latest user message asks for more work, do it (call write_section for any new section). Otherwise reply with one sentence that sums up the outline.`;

const sectionInput = z.object({
  title: z.string().max(80),
  points: z.array(z.string().max(240)).min(1).max(5),
});

const asSection = (v: unknown) => {
  const o = (typeof v === "object" && v !== null ? v : {}) as { title?: unknown; points?: unknown };
  return {
    title: typeof o.title === "string" ? o.title.slice(0, 80) : "",
    points: Array.isArray(o.points) ? o.points.filter((p): p is string => typeof p === "string").slice(0, 5) : [],
  };
};

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

export function startRun(o: RunOptions): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const steering = createSteering();
  const abort = new AbortController();
  const signals = [abort.signal, AbortSignal.timeout(o.timeoutMs ?? 55_000)];
  if (o.abortSignal) signals.push(o.abortSignal);
  const signal = AbortSignal.any(signals);

  let closed = false;
  let ended = false;
  let step = -1;
  let sectionCount = 0;
  let nextSeq = 1;
  const kinds = new Map<string, MessageKind>();
  const landed = new Set<string>();
  const counts = { steer: 0, queue: 0 };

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
    emit({ t: "landed", id, kind, step: at });
  };

  const live: LiveRun = {
    deliver(msg): DeliverResult {
      if (ended) return "ended";
      if (kinds.has(msg.id) || msg.seq < nextSeq) return "duplicate";
      const limit = msg.kind === "steer" ? LIMITS.steersPerRun : LIMITS.queuedPerRun;
      if (counts[msg.kind] >= limit) return "limit";
      counts[msg.kind] += 1;
      nextSeq = Math.max(nextSeq, msg.seq + 1);
      kinds.set(msg.id, msg.kind);
      emit({ t: "received", id: msg.id, kind: msg.kind, step: Math.max(0, step) });
      const send = msg.kind === "steer" ? steering.steer(msg.text, { id: msg.id }) : steering.queue(msg.text, { id: msg.id });
      void send.then((outcome) => {
        if (outcome.type === "delivered") markLanded(msg.id, outcome.stepNumber);
        else emit({ t: "missed", id: msg.id, kind: msg.kind, reason: outcome.reason });
      });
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
              if (m) live.deliver({ ...m, seq });
            })
            .catch(() => undefined)
            .finally(() => (polling = false));
        }, o.relayPollMs ?? 400);
      }

      emit({ t: "run", runId: o.runId, model: o.modelId, remainingToday: o.remainingToday });

      const result = streamText({
        model: o.model,
        instructions: INSTRUCTIONS,
        prompt: o.brief,
        tools: {
          write_section: tool({
            description: "Write the next section of the proposal outline.",
            inputSchema: sectionInput,
            execute: async () => {
              sectionCount += 1;
              await sleep(o.paceMs ?? 1500, signal);
              return { ok: true, sectionsWritten: sectionCount };
            },
          }),
        },
        prepareStep: ({ steps }) => {
          const written = steps.reduce(
            (n, s) => n + s.toolCalls.filter((c) => c.toolName === "write_section").length,
            0,
          );
          if (written < LIMITS.sections) return { toolChoice: { type: "tool", toolName: "write_section" } };
          if (written >= LIMITS.maxSections) return { toolChoice: "none", instructions: `${INSTRUCTIONS}\n${WRAP_UP}` };
          return { toolChoice: "auto", instructions: `${INSTRUCTIONS}\n${WRAP_UP}` };
        },
        stopWhen: isStepCount(LIMITS.maxSteps),
        maxOutputTokens: 700,
        maxRetries: 1,
        abortSignal: signal,
        experimental_steering: steering,
        // The SDK's default onError prints the full error, which can echo the
        // prompt. Errors still arrive as an `error` stream part, handled below.
        onError: () => undefined,
        providerOptions: o.providerOptions as never,
      });

      const inputs = new Map<string, { index: number; text: string }>();
      let sectionIndex = -1;
      const openSection = (id: string) => {
        let s = inputs.get(id);
        if (!s) {
          sectionIndex += 1;
          s = { index: sectionIndex, text: "" };
          inputs.set(id, s);
        }
        return s;
      };

      for await (const part of result.fullStream) {
        switch (part.type) {
          case "start-step":
            step += 1;
            emit({ t: "step", step });
            break;
          case "steering-message":
            markLanded(part.id, part.stepNumber);
            break;
          case "tool-input-start":
            if (part.toolName === "write_section") {
              const s = openSection(part.id);
              emit({ t: "section", step, index: s.index, title: "", points: [], done: false });
            }
            break;
          case "tool-input-delta": {
            const s = inputs.get(part.id);
            if (!s) break;
            s.text += part.delta;
            const { value } = await parsePartialJson(s.text);
            emit({ t: "section", step, index: s.index, ...asSection(value), done: false });
            break;
          }
          case "tool-call":
            if (part.toolName === "write_section") {
              const s = openSection(part.toolCallId);
              emit({ t: "section", step, index: s.index, ...asSection(part.input), done: true });
            }
            break;
          case "text-delta":
            if (part.text) emit({ t: "text", step, delta: part.text });
            break;
          case "error":
            throw part.error;
        }
      }
      emit({ t: "done", steps: step + 1, sections: sectionIndex + 1 });
    } catch (e) {
      const clientGone = abort.signal.aborted || (o.abortSignal?.aborted ?? false);
      if (!clientGone) {
        o.logError?.(e instanceof Error ? e.name : "UnknownError");
        emit({
          t: "error",
          message: signal.aborted
            ? "The run took too long and was stopped. Try again."
            : "The agent stopped unexpectedly. Try again in a moment.",
        });
      }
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
