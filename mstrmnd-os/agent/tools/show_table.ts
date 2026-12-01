import { defineTool } from "eve/tools";
import { tableSchema } from "../../lib/genui";

/** Generative UI: the chat renders this call's output as a component. */
export default defineTool({
  description:
    "Render a data table in the chat. Use it for structured comparisons and lists of records (up to 12 columns, 200 rows). Put the data in rows keyed by column key. The person sees the rendered component, so don't repeat its contents in prose; add a one-line takeaway instead.",
  inputSchema: tableSchema,
  async execute(spec) {
    return { ui: "show_table", rendered: true, spec };
  },
});
