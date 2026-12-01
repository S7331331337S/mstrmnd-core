import { defineTool } from "eve/tools";
import { controlsCardSchema } from "../../lib/genui";

/**
 * Generative UI: a panel of knobs (sliders, toggles, choices, colors) the
 * person can turn. Values are clamped to the ranges declared here and sent back
 * to the agent as a message when they press the button.
 */
export default defineTool({
  description: [
    "Show a control panel of tunable parameters (Leva/Tweakpane style) so the person can adjust values by feel instead of typing numbers. Use it whenever a result depends on a few continuous or categorical choices: thresholds, weights, scenarios, budgets, colors, a chart's smoothing, a simulation's rates.",
    "Each control has a unique `key` (letters/digits/_), a `label`, and a typed default `value`: `number` (min, max, optional step, optional unit), `toggle`, `select` (2 to 8 options), or `color` (#RRGGBB). Up to 12 controls. Pick sensible ranges: the person can only move within them.",
    "The panel does not recompute anything by itself. When the person presses the button, their values come back to you as a message (\"Control values for ...: key=value, ...\"); then recompute and show the result (a chart, table, shader, plan...). For live shader tuning, prefer declaring `params` on show_shader, which updates the picture instantly with no round trip.",
    "The person sees the panel, so don't list the controls in prose; add one line saying what to try.",
  ].join("\n\n"),
  inputSchema: controlsCardSchema,
  async execute(spec) {
    return { ui: "show_controls", rendered: true, spec };
  },
});
