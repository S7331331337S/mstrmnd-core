import { defineTool } from "eve/tools";
import { linkSchema } from "../../lib/genui";

/** Generative UI: the chat renders this call's output as a component. */
export default defineTool({
  description:
    "Render link preview cards for sources, documents or pages you reference. Only http(s) URLs you actually know; never invent URLs. The person sees the rendered component, so don't repeat its contents in prose; add a one-line takeaway instead.",
  inputSchema: linkSchema,
  async execute(spec) {
    return { ui: "show_links", rendered: true, spec };
  },
});
