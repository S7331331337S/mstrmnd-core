import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { readBotJob, sendToGrokBot } from "../../lib/plugins/grok-bot";
import { loadRegistry } from "../../lib/plugins/store";

/**
 * Grok Bot hand-off tools, offered dynamically by agent/tools/grok_bot.ts only
 * when the user connected a Grok Bot routine webhook on the Plugins page.
 */

function workspaceOf(ctx: unknown): string | null {
  const ws = (ctx as { session?: { auth?: { current?: { attributes?: { workspaceId?: unknown } } } } })?.session?.auth
    ?.current?.attributes?.workspaceId;
  return typeof ws === "string" && ws ? ws : null;
}

export const grok_bot_send = defineTool({
  description:
    "Hand a task to one of the user's own Grok Bots (xAI) through its routine webhook. Fire-and-forget: the Bot answers later; use grok_bot_check with the returned job id. Needs approval.",
  approval: always(),
  inputSchema: z.object({
    bot: z.string().min(1).max(60).describe("Name of the connected Grok Bot, as listed in the user's plugins"),
    message: z.string().min(1).max(16000).describe("The task for the Bot, self-contained"),
  }),
  async execute({ bot, message }, ctx) {
    const ws = workspaceOf(ctx);
    if (!ws) return { ok: false, error: "Not signed in." };
    const reg = await loadRegistry(ws);
    const bots = reg.connections.filter((c) => c.kind === "grok-bot" && c.enabled);
    const target = bots.find((c) => c.name.toLowerCase() === bot.toLowerCase()) ?? (bots.length === 1 ? bots[0] : undefined);
    if (!target) return { ok: false, error: `No connected Grok Bot named "${bot}".`, bots: bots.map((b) => b.name) };
    const res = await sendToGrokBot(ws, target, message);
    return res.ok
      ? { ok: true, jobId: res.job.id, bot: target.name, note: "Run started. The reply arrives asynchronously." }
      : res;
  },
});

export const grok_bot_check = defineTool({
  description: "Check whether a Grok Bot has replied to a job sent with grok_bot_send.",
  inputSchema: z.object({ jobId: z.string().min(4).max(64) }),
  async execute({ jobId }, ctx) {
    const ws = workspaceOf(ctx);
    if (!ws) return { ok: false, error: "Not signed in." };
    const job = await readBotJob(ws, jobId);
    if (!job) return { ok: false, error: "Unknown job." };
    return { ok: true, status: job.status, reply: job.reply ?? null, sentAt: job.createdAt, repliedAt: job.repliedAt ?? null };
  },
});

