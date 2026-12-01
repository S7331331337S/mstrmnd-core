import { defineDynamic } from "eve/tools";
import { pluginsEnabled } from "../../lib/plugins/flag";
import { loadRegistry } from "../../lib/plugins/store";
import { grok_bot_check, grok_bot_send } from "../lib/grok-bot-tools";

/**
 * Offered only when the user connected a Grok Bot routine webhook on the
 * Plugins page. `grok_bot_send` is approval-gated (it wakes another agent);
 * `grok_bot_check` reads the Bot's reply once its routine posts back.
 */
export default defineDynamic(async (ctx) => {
  if (!pluginsEnabled()) return null;
  const ws = ctx.session.auth.current?.attributes?.workspaceId;
  if (typeof ws !== "string" || !ws) return null;
  const hasBot = await ctx.memo(`grok-bot:${ws}:${ctx.turn?.id ?? "none"}`, async () => {
    try {
      const reg = await loadRegistry(ws);
      return reg.connections.some((c) => c.kind === "grok-bot" && c.enabled);
    } catch {
      return false;
    }
  });
  return hasBot ? { grok_bot_send, grok_bot_check } : null;
});
