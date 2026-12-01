import { defineTool } from "eve/tools";
import { chartSchema } from "../../lib/genui";

/** Generative UI: the chat renders this call's output as a component. */
export default defineTool({
  description:
    "Render a bar or line chart in the chat. Use it for trends or comparisons of numbers (up to 4 series and 48 points). Values must be plain numbers. The person sees the rendered component, so don't repeat its contents in prose; add a one-line takeaway instead.",
  inputSchema: chartSchema,
  async execute(spec) {
    return { ui: "show_chart", rendered: true, spec };
  },
});
