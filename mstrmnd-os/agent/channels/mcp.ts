import { extractBearerToken, type AuthFn } from "eve/channels/auth";
import { mcpChannel } from "eve/channels/mcp";
import { pluginsEnabled } from "../../lib/plugins/flag";
import { verifyAgentKey } from "../../lib/plugins/agent-keys";

/**
 * MSTRMND as an MCP server, so outside agents (Grok Bot, Muse Code, Claude
 * Code, Cursor, Codex…) can hand Maestro long-running work:
 * `agent_start` / `agent_get` / `agent_update` / `agent_cancel` at
 * /eve/v1/mcp. Work is durable (Vercel Workflow) and survives restarts and
 * redeploys. Each caller authenticates with a per-user agent key created on
 * the Plugins page, so invocations and Third-Mind memory stay in that user's
 * workspace. With the plugins flag off, every request gets a 401.
 */
function agentKey(): AuthFn<Request> {
  return async (request) => {
    if (!pluginsEnabled()) return null;
    const hit = await verifyAgentKey(extractBearerToken(request.headers.get("authorization")));
    if (!hit) return null;
    return {
      authenticator: "agent-key",
      principalId: hit.userId,
      principalType: "user",
      attributes: { email: hit.email, name: hit.name, workspaceId: hit.workspaceId, agentKeyId: hit.keyId },
    };
  };
}

export default mcpChannel({
  auth: [agentKey()],
  agent: true,
  tools: false,
});
