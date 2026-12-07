import { reviseIdentity } from "../lib/alliance-memory";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { identityRevisionSchema } from "../lib/alliance";
import { scopeFromCtx } from "../lib/scope";
import { thirdMind } from "../lib/third-mind";

export default defineTool({
  description: "Propose an evidence-backed refinement of an agent's interests and learned identity. Requires human approval. Cannot change the seed, instructions, tools, or permissions.",
  approval: always(),
  inputSchema: identityRevisionSchema,
  async execute(input, ctx) {
    const row = await reviseIdentity(thirdMind(), scopeFromCtx(ctx), input);
    return { id: row.id, key: row.key, status: "operator-approved-refinement" };
  },
});
