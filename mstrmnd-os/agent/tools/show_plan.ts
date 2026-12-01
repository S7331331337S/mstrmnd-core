import { defineTool } from "eve/tools";
import { planSchema } from "../../lib/genui";

/** Generative UI: the chat renders this call's output as a component. */
export default defineTool({
  description:
    "Render a step-by-step plan or checklist with a status per step (todo, doing, done, blocked). Re-render it as steps progress. The person sees the rendered component, so don't repeat its contents in prose; add a one-line takeaway instead.",
  inputSchema: planSchema,
  async execute(spec) {
    return { ui: "show_plan", rendered: true, spec };
  },
});
