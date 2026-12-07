import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import type { RunState, StepKind, StepState } from "@mstrmnd/schemas";
import { nowIso } from "./operator-scope";

/**
 * Durable, host-agnostic workflow engine.
 *
 * A workflow body is ordinary async code that calls `ctx.step(id, …)` for
 * each unit of work. Every step is journaled on the run (`run.stepStates`)
 * and persisted write-ahead, so:
 *
 * - a resumed run replays journaled results instead of re-executing steps
 *   (the plan is never regenerated, tools are never re-invoked);
 * - an interrupted consequential step is reconciled, never blindly repeated;
 * - approval steps suspend the run (`waiting`) and resume where they left off;
 * - cancellation is checked before every step and between retries.
 *
 * Persistence is a `RunStore` seam. The file store is the local-first default;
 * a Postgres or Workflow-world store is an adapter, not a domain change.
 */

export const TERMINAL_RUN_STATUSES = ["succeeded", "failed", "cancelled"] as const;

export function isTerminalRun(run: Pick<RunState, "status">): boolean {
  return (TERMINAL_RUN_STATUSES as readonly string[]).includes(run.status);
}

/** Errors that must not be retried (policy denials, input drift, reconciliation). */
export class NonRetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableError";
  }
}

export class RunCancelledError extends Error {
  constructor(message = "run cancelled by operator") {
    super(message);
    this.name = "RunCancelledError";
  }
}

export class StepTimeoutError extends Error {
  constructor(stepId: string, timeoutMs: number) {
    super(`step ${stepId} timed out after ${timeoutMs}ms`);
    this.name = "StepTimeoutError";
  }
}

export class RunLockedError extends Error {
  constructor(runId: string) {
    super(`run ${runId} is being executed by another worker`);
    this.name = "RunLockedError";
  }
}

/** Thrown by `handle.wait()`; the engine turns it into a `waiting` run. */
export class WorkflowSuspend extends Error {
  constructor(
    readonly stepId: string,
    readonly reason: string
  ) {
    super(`suspended at ${stepId}: ${reason}`);
    this.name = "WorkflowSuspend";
  }
}

// ---------------------------------------------------------------------------
// Run store seam
// ---------------------------------------------------------------------------

export interface RunLease {
  release(): Promise<void>;
}

export interface RunStore {
  load(runId: string): Promise<RunState | undefined>;
  save(run: RunState): Promise<void>;
  /** Exclusive execution lease. Throws RunLockedError when held by a live worker. */
  acquire(runId: string): Promise<RunLease>;
  /** Out-of-band cancel marker; never races with the executing worker's saves. */
  requestCancel(runId: string): Promise<void>;
  isCancelRequested(runId: string): Promise<boolean>;
}

/** In-process store (dry-run, tests). Values are cloned so callers cannot alias journal state. */
export class MemoryRunStore implements RunStore {
  private runs = new Map<string, RunState>();
  private locks = new Set<string>();
  private cancels = new Set<string>();

  async load(runId: string): Promise<RunState | undefined> {
    const run = this.runs.get(runId);
    return run ? structuredClone(run) : undefined;
  }

  async save(run: RunState): Promise<void> {
    this.runs.set(run.runId, structuredClone(run));
  }

  async acquire(runId: string): Promise<RunLease> {
    if (this.locks.has(runId)) throw new RunLockedError(runId);
    this.locks.add(runId);
    return { release: async () => void this.locks.delete(runId) };
  }

  async requestCancel(runId: string): Promise<void> {
    this.cancels.add(runId);
  }

  async isCancelRequested(runId: string): Promise<boolean> {
    return this.cancels.has(runId);
  }
}

interface LockRecord {
  owner: string;
  host: string;
  pid: number;
  acquiredAt: string;
}

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function assertRunId(runId: string): void {
  if (!RUN_ID_PATTERN.test(runId)) throw new Error(`invalid run id: ${runId}`);
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Local-first store under `.mstrmnd/runs/` (same path runs used before).
 * Saves are atomic (tmp + rename). Leases are `wx` lock files; a lock is
 * stale when its owner process is gone (same host) or it exceeds `staleLockMs`.
 */
export class FileRunStore implements RunStore {
  constructor(
    private readonly dir: string,
    private readonly opts: { staleLockMs?: number } = {}
  ) {}

  private path(runId: string, ext: string): string {
    assertRunId(runId);
    return join(this.dir, `${runId}${ext}`);
  }

  private async ensureDir(): Promise<void> {
    if (!existsSync(this.dir)) await mkdir(this.dir, { recursive: true });
  }

  async load(runId: string): Promise<RunState | undefined> {
    const file = this.path(runId, ".json");
    if (!existsSync(file)) return undefined;
    return JSON.parse(await readFile(file, "utf8")) as RunState;
  }

  async save(run: RunState): Promise<void> {
    await this.ensureDir();
    const file = this.path(run.runId, ".json");
    const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    await writeFile(tmp, JSON.stringify(run, null, 2), "utf8");
    await rename(tmp, file);
  }

  async acquire(runId: string): Promise<RunLease> {
    await this.ensureDir();
    const lockPath = this.path(runId, ".lock");
    const record: LockRecord = {
      owner: randomUUID(),
      host: hostname(),
      pid: process.pid,
      acquiredAt: nowIso(),
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const handle = await open(lockPath, "wx");
        await handle.writeFile(JSON.stringify(record), "utf8");
        await handle.close();
        return {
          release: async () => {
            const current = await this.readLock(lockPath);
            if (current?.owner === record.owner) await rm(lockPath, { force: true });
          },
        };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        if (attempt === 0 && (await this.isStale(lockPath))) {
          await rm(lockPath, { force: true });
          continue;
        }
        throw new RunLockedError(runId);
      }
    }
    throw new RunLockedError(runId);
  }

  private async readLock(lockPath: string): Promise<LockRecord | undefined> {
    try {
      return JSON.parse(await readFile(lockPath, "utf8")) as LockRecord;
    } catch {
      return undefined;
    }
  }

  private async isStale(lockPath: string): Promise<boolean> {
    const lock = await this.readLock(lockPath);
    if (lock && lock.host === hostname() && !processAlive(lock.pid)) return true;
    try {
      const info = await stat(lockPath);
      return Date.now() - info.mtimeMs > (this.opts.staleLockMs ?? 15 * 60_000);
    } catch {
      return true;
    }
  }

  async requestCancel(runId: string): Promise<void> {
    await this.ensureDir();
    await writeFile(this.path(runId, ".cancel"), nowIso(), "utf8");
  }

  async isCancelRequested(runId: string): Promise<boolean> {
    return existsSync(this.path(runId, ".cancel"));
  }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

export type ReconcileResult<T> = { done: true; output: T } | { done: false };

export interface StepOptions<T> {
  kind: StepKind;
  /** Attempts per execution session (default 1). Interrupted attempts get a fresh budget on resume. */
  maxAttempts?: number;
  timeoutMs?: number;
  /** Base backoff between attempts; doubles each retry. */
  backoffMs?: number;
  /** Side effect that must never be duplicated. Requires `reconcile` to retry or resume. */
  consequential?: boolean;
  /** Stable input; hashed into the idempotency key and checked on replay. */
  input?: unknown;
  /** Did the side effect already happen? Consulted before re-running a consequential step. */
  reconcile?: () => Promise<ReconcileResult<T>>;
}

export interface StepHandle {
  readonly stepId: string;
  readonly attempt: number;
  readonly idempotencyKey: string;
  readonly signal: AbortSignal;
  /** Suspend the run here; resuming re-enters this step. */
  wait(reason: string): never;
  /** Persist the run mid-step (e.g. after reserving budget). */
  checkpoint(): Promise<void>;
}

export function stepIdempotencyKey(runId: string, stepId: string, input: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify([runId, stepId, input ?? null]))
    .digest("hex");
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isRetryable(err: unknown): boolean {
  return !(
    err instanceof NonRetryableError ||
    err instanceof RunCancelledError ||
    err instanceof WorkflowSuspend
  );
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });

export class WorkflowContext {
  constructor(
    readonly run: RunState,
    private readonly store: RunStore,
    private readonly signal?: AbortSignal
  ) {
    run.stepStates ??= [];
  }

  async persist(): Promise<void> {
    this.run.updatedAt = nowIso();
    await this.store.save(this.run);
  }

  async assertNotCancelled(): Promise<void> {
    if (this.signal?.aborted || (await this.store.isCancelRequested(this.run.runId))) {
      this.run.cancelRequested = true;
      throw new RunCancelledError();
    }
  }

  getStep(stepId: string): StepState | undefined {
    return this.run.stepStates?.find((s) => s.stepId === stepId);
  }

  async step<T>(
    stepId: string,
    opts: StepOptions<T>,
    fn: (handle: StepHandle) => Promise<T>
  ): Promise<T> {
    await this.assertNotCancelled();
    const key = stepIdempotencyKey(this.run.runId, stepId, opts.input);
    const maxAttempts = Math.max(1, opts.maxAttempts ?? 1);
    let state = this.getStep(stepId);

    if (state) {
      if (state.idempotencyKey !== key) {
        throw new NonRetryableError(
          `step ${stepId} input changed since it was journaled; refusing non-deterministic replay`
        );
      }
      if (state.status === "succeeded" || state.status === "skipped") {
        return state.output as T;
      }
      if (state.status === "running" && state.consequential) {
        // Crashed mid-effect: only the reconciler can say whether it happened.
        const settled = await this.reconcileOrRefuse(state, opts);
        if (settled) return settled.output;
      }
    } else {
      state = {
        stepId,
        kind: opts.kind,
        status: "pending",
        attempt: 0,
        maxAttempts,
        idempotencyKey: key,
        consequential: Boolean(opts.consequential),
        timeoutMs: opts.timeoutMs,
      };
      this.run.stepStates!.push(state);
    }

    for (let sessionAttempt = 1; ; sessionAttempt++) {
      state.attempt += 1;
      state.maxAttempts = state.attempt - sessionAttempt + maxAttempts;
      state.status = "running";
      state.startedAt = nowIso();
      delete state.error;
      delete state.waitReason;
      await this.persist();

      try {
        const output = await this.runAttempt(state, opts, fn);
        state.status = "succeeded";
        state.output = output;
        state.finishedAt = nowIso();
        await this.persist();
        return output;
      } catch (err) {
        if (err instanceof WorkflowSuspend) {
          state.status = "waiting";
          state.waitReason = err.reason;
          await this.persist();
          throw err;
        }
        if (err instanceof RunCancelledError) {
          state.status = "cancelled";
          state.finishedAt = nowIso();
          await this.persist();
          throw err;
        }
        state.error = errorMessage(err);
        let canRetry = isRetryable(err) && sessionAttempt < maxAttempts;
        if (canRetry && state.consequential) {
          // A failed consequential attempt may still have taken effect.
          const settled = opts.reconcile ? await opts.reconcile() : undefined;
          if (settled?.done) {
            state.status = "succeeded";
            state.output = settled.output;
            state.finishedAt = nowIso();
            await this.persist();
            return settled.output;
          }
          canRetry = Boolean(settled);
        }
        if (!canRetry) {
          state.status = "failed";
          state.finishedAt = nowIso();
          await this.persist();
          throw err;
        }
        state.status = "pending";
        await this.persist();
        await sleep((opts.backoffMs ?? 0) * 2 ** (sessionAttempt - 1), this.signal);
        await this.assertNotCancelled();
      }
    }
  }

  private async reconcileOrRefuse<T>(
    state: StepState,
    opts: StepOptions<T>
  ): Promise<{ output: T } | undefined> {
    if (!opts.reconcile) {
      state.status = "failed";
      state.error =
        "interrupted during a consequential side effect with no reconciler; operator must verify before re-running";
      state.finishedAt = nowIso();
      await this.persist();
      throw new NonRetryableError(`step ${state.stepId}: ${state.error}`);
    }
    const settled = await opts.reconcile();
    if (!settled.done) return undefined;
    state.status = "succeeded";
    state.output = settled.output;
    state.finishedAt = nowIso();
    await this.persist();
    return { output: settled.output };
  }

  private async runAttempt<T>(
    state: StepState,
    opts: StepOptions<T>,
    fn: (handle: StepHandle) => Promise<T>
  ): Promise<T> {
    const controller = new AbortController();
    const onAbort = () => controller.abort(new RunCancelledError());
    this.signal?.addEventListener("abort", onAbort, { once: true });
    const handle: StepHandle = {
      stepId: state.stepId,
      attempt: state.attempt,
      idempotencyKey: state.idempotencyKey,
      signal: controller.signal,
      wait: (reason: string): never => {
        throw new WorkflowSuspend(state.stepId, reason);
      },
      checkpoint: () => this.persist(),
    };

    let timer: NodeJS.Timeout | undefined;
    const racers: Promise<T>[] = [fn(handle)];
    if (opts.timeoutMs && opts.timeoutMs > 0) {
      racers.push(
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => {
            const err = new StepTimeoutError(state.stepId, opts.timeoutMs!);
            controller.abort(err);
            reject(err);
          }, opts.timeoutMs);
        })
      );
    }
    if (this.signal) {
      racers.push(
        new Promise<T>((_, reject) => {
          if (this.signal!.aborted) reject(new RunCancelledError());
          this.signal!.addEventListener("abort", () => reject(new RunCancelledError()), { once: true });
        })
      );
    }
    try {
      return await Promise.race(racers);
    } finally {
      if (timer) clearTimeout(timer);
      this.signal?.removeEventListener("abort", onAbort);
    }
  }
}

export type WorkflowOutcome = "succeeded" | "waiting" | "cancelled" | "failed";

/**
 * Execute (or resume) a workflow body under an exclusive lease. Sets the
 * run's status from the outcome and persists it. Throws RunLockedError when
 * another worker holds the run.
 */
export async function runWorkflow(
  run: RunState,
  store: RunStore,
  body: (ctx: WorkflowContext) => Promise<void>,
  opts: {
    signal?: AbortSignal;
    onSettled?: (run: RunState, outcome: WorkflowOutcome, error?: unknown) => void | Promise<void>;
  } = {}
): Promise<RunState> {
  const lease = await store.acquire(run.runId);
  try {
    const ctx = new WorkflowContext(run, store, opts.signal);
    run.status = "running";
    delete run.waitingOn;
    delete run.error;
    await ctx.persist();

    let outcome: WorkflowOutcome;
    let failure: unknown;
    try {
      await ctx.assertNotCancelled();
      await body(ctx);
      outcome = "succeeded";
    } catch (err) {
      failure = err;
      if (err instanceof WorkflowSuspend) {
        outcome = "waiting";
        run.waitingOn = { stepId: err.stepId, reason: err.reason };
      } else if (err instanceof RunCancelledError) {
        outcome = "cancelled";
        run.error = err.message;
      } else {
        outcome = "failed";
        run.error = errorMessage(err);
      }
    }
    run.status = outcome;
    await opts.onSettled?.(run, outcome, failure);
    await ctx.persist();
    return run;
  } finally {
    await lease.release();
  }
}
