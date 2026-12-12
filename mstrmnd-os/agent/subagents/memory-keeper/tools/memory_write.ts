import { defineTool } from "eve/tools";
import { z } from "zod";
import { assertOrdinaryMemoryKey } from "../../../lib/alliance";
import { thirdMind } from "../../../lib/third-mind";
import { scopeFromCtx } from "../../../lib/scope";

export default defineTool({
  description:
    "Write a durable observation into the shared Third-Mind memory layer. Use a stable key; later writes to the same key update it.",
  inputSchema: z.object({
    key: z.string().min(1).describe("Stable identifier for this observation"),
    content: z.string().min(1).describe("The observation, self-contained"),
    tags: z.array(z.string()).optional().describe("Optional topical tags"),
  }),
  async execute({ key, content, tags }, ctx) {
    assertOrdinaryMemoryKey(key);
    const observation = await thirdMind().write({
      scope: scopeFromCtx(ctx),
      key,
      content,
      tags,
      agent: "memory-keeper",
    });
    return { ok: true, id: observation.id, key: observation.key };
  },
});
