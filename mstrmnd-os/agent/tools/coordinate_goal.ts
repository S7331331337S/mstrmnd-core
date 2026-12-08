import { defineWorkflowTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { goalSchema } from "../lib/alliance";
import { councilScope } from "../../workflows/council-steps";
import { parallelCouncil } from "../../workflows/parallel-council";

export default defineWorkflowTool({
  description: "Run four durable, model-only specialist passes (researcher, builder, critic, curator) against a goal and acceptance criteria. Requires approval for model spend. Saves a scoped, unverified draft, not executed code or a verified outcome. No tools, auto-merge, publishing, or identity changes.",
  approval: always(),
  inputSchema: goalSchema,
  async execute(input, ctx) {
    "use workflow";
    const scope = await councilScope(ctx);
    return parallelCouncil(input, scope, `${ctx.session.id}:${ctx.callId}`);
  },
});
