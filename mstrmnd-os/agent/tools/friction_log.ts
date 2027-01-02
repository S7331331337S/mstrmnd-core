import { defineTool } from "eve/tools";
import { never } from "eve/tools/approval";
import { frictionLogSchema, frictionStore, logFriction } from "../lib/friction";
import { agentFromCtx, scopeFromCtx } from "../lib/scope";

export default defineTool({
  description:
    "Record a friction event in the self-improvement ledger (deduped by topic_key). Call only when a run or tool call failed after its normal retry (failed_run), the same step needed 2+ retries (retry), a needed tool/connector/permission was missing (missing_tool), or a human corrected your output or approach (correction). Not for every turn. Records only; it never changes instructions, skills or policy. Never include secrets or personal data.",
  // Recording friction does not change behavior, so no approval prompt. Bounded by a daily cap and field limits.
  approval: never(),
  inputSchema: frictionLogSchema,
  async execute(input, ctx) {
    return logFriction(frictionStore(), scopeFromCtx(ctx), input, { source: agentFromCtx(ctx, "maestro") });
  },
});
