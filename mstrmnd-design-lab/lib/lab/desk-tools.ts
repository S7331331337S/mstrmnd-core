/**
 * The desk's agent tools. The server hands these schemas to the model with no
 * `execute`, so every call streams to the browser, which runs it through the
 * UI SDK bridge (`agent.act` → NumberInput `setValue`). That keeps the
 * "human wins" rule where the human is: in the page.
 */
import { z } from "zod";
import { DESK_KEYS, SCENE_NAMES, describeRanges } from "./desk-controls";

const id = z.enum(DESK_KEYS).describe("Control id");

export const setControlInput = z.object({
  id,
  value: z.number().describe("Target value. Out-of-range values are clamped to the control's range."),
});

export const sweepInput = z.object({
  id,
  to: z.number().describe("Value to glide to (clamped to the range)."),
  ms: z.number().describe("Duration in milliseconds, 200–6000.").optional(),
});

export const applySceneInput = z.object({ name: z.enum(SCENE_NAMES as [string, ...string[]]).describe("Scene name") });

export const DESK_TOOL_DEFS = {
  set_control: {
    description: `Set one control on the mixing desk at once. Ranges: ${describeRanges()}.`,
    inputSchema: setControlInput,
  },
  sweep: {
    description: "Glide one control to a value over time, like turning a knob by hand. Use for 'sweep', 'ramp', 'slowly'. A person can grab the control mid-sweep; then the sweep stops and their value stands.",
    inputSchema: sweepInput,
  },
  apply_scene: {
    description: `Glide several controls to a named scene: ${SCENE_NAMES.join(", ")}.`,
    inputSchema: applySceneInput,
  },
} as const;

export type DeskToolName = keyof typeof DESK_TOOL_DEFS;
export const DESK_TOOL_NAMES = Object.keys(DESK_TOOL_DEFS) as DeskToolName[];

/** What a tool call reports back to the model and shows on its chip. */
export type DeskToolOutput =
  | { status: "applied"; id?: string; value?: number; clamped?: boolean; applied?: Record<string, number> }
  | { status: "skipped"; id: string; reason: "you were holding it"; heldAt: number; skipped?: string[]; applied?: Record<string, number> }
  | { status: "error"; message: string };

export function parseDeskTool(name: string, input: unknown) {
  if (name === "set_control") return { name, input: setControlInput.parse(input) } as const;
  if (name === "sweep") return { name, input: sweepInput.parse(input) } as const;
  if (name === "apply_scene") return { name, input: applySceneInput.parse(input) } as const;
  throw new Error(`Unknown tool ${name}`);
}

export const MAX_USER_MESSAGES = 20;
/** Model round trips allowed after one user message (tool call → result → next step). */
export const MAX_AUTO_STEPS = 6;
