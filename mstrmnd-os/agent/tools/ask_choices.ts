import { defineTool } from "eve/tools";
import { choicesSchema } from "../../lib/genui";

/**
 * Generative UI: quick-reply choice card. The person's pick comes back as
 * their next message, so end the turn after calling this.
 */
export default defineTool({
  description:
    "Show the person a quick-reply choice card (2-8 options, optional free-text 'other'). Their answer arrives as their next message, so call this last and end your turn without asking the question again in prose. Use it when a decision between concrete options unblocks the work; for approvals of consequential actions use an approval-gated tool instead.",
  inputSchema: choicesSchema,
  async execute(spec) {
    return { ui: "ask_choices", rendered: true, awaiting: "the person's choice as their next message", spec };
  },
});
