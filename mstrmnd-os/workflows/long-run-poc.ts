import { sleep } from "workflow";

/**
 * Proof of concept: one durable run that outlives a Vercel Function's max
 * duration (300 s default, 800 s Pro max). The workflow checkpoints a step,
 * sleeps for `minutes` (the function is NOT running while it sleeps; no
 * compute is billed), then resumes in a fresh invocation and finishes.
 *
 * Started from app/api/poc/long-run (non-production only). See
 * docs/long-running-agents.md.
 */

async function stamp(label: string): Promise<{ label: string; at: string; pid: number }> {
  "use step";
  return { label, at: new Date().toISOString(), pid: process.pid };
}

export async function longRunPoc(minutes: number) {
  "use workflow";
  const started = await stamp("started");
  await sleep(`${Math.min(Math.max(minutes, 1), 30)}m`);
  const resumed = await stamp("resumed");
  const elapsedMs = new Date(resumed.at).getTime() - new Date(started.at).getTime();
  return { started, resumed, elapsedSeconds: Math.round(elapsedMs / 1000), outlivedFunctionLimit: elapsedMs > 300_000 };
}
