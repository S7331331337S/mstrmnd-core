import { defineTool } from "eve/tools";
import { metricsSchema } from "../../lib/genui";

/** Generative UI: the chat renders this call's output as a component. */
export default defineTool({
  description:
    "Render a row of status/metric cards (KPIs, health, counts) with optional delta, trend and status. The person sees the rendered component, so don't repeat its contents in prose; add a one-line takeaway instead.",
  inputSchema: metricsSchema,
  async execute(spec) {
    return { ui: "show_metrics", rendered: true, spec };
  },
});
