import { deskLiveChatEnabled } from "@/lib/lab/desk-access";
import { convertToModelMessages, streamText, tool, type UIMessage } from "ai";
import { DESK_DEFAULTS, DESK_KEYS, DESK_SPECS, SCENES, clampDesk, type DeskValues } from "@/lib/lab/desk-controls";
import { DESK_TOOL_DEFS, MAX_USER_MESSAGES } from "@/lib/lab/desk-tools";

/**
 * Mixing desk chat. The model call goes through AI Gateway with the
 * project's Vercel OIDC token (no API key, no new env). Tools have no
 * `execute`: each call streams to the browser, which turns the knobs.
 * No database, no logging of prompt text.
 */
export const maxDuration = 30;

const MODEL = "google/gemini-2.5-flash";
/** Per-instance daily ceiling on model calls, so an internal preview can't run up spend. */
const DAILY_CAP = 300;
let day = "";
let used = 0;

const tools = {
  set_control: tool({ description: DESK_TOOL_DEFS.set_control.description, inputSchema: DESK_TOOL_DEFS.set_control.inputSchema }),
  sweep: tool({ description: DESK_TOOL_DEFS.sweep.description, inputSchema: DESK_TOOL_DEFS.sweep.inputSchema }),
  apply_scene: tool({ description: DESK_TOOL_DEFS.apply_scene.description, inputSchema: DESK_TOOL_DEFS.apply_scene.inputSchema }),
};

function panelLine(raw: unknown): string {
  const src = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const v = Object.fromEntries(
    DESK_KEYS.map((k) => [k, typeof src[k] === "number" ? clampDesk(k, src[k] as number).value : DESK_DEFAULTS[k]]),
  ) as DeskValues;
  return DESK_KEYS.map((k) => `${k} (${DESK_SPECS[k].label}) = ${v[k]}`).join(", ");
}

const SYSTEM = (panel: string) => `You drive a hardware mixing desk that controls a liquid-chrome shader.
Use the tools to change it; never just describe a change. Keep replies to one short sentence.
Mappings: "darker" or "softer light" = lower specular; "brighter" or "sharper" = higher specular; "slower"/"faster" = speed;
"calmer" = fewer blobs, higher viscosity, lower speed; "busier" = more blobs; "move it right/left" = position; "merge"/"pool" = coalesce; "rainbow"/"colour fringe" = fringe.
Prefer sweep for anything gradual ("sweep", "ramp", "slowly"), 1500–4000 ms. Scenes: ${Object.keys(SCENES).join(", ")}.
If a tool result says "skipped: you were holding it", the person has that control: leave it alone and do not retry it.
Current panel: ${panel}.`;

export async function POST(req: Request) {
  if (!deskLiveChatEnabled()) {
    return Response.json({ error: "Live chat is only available in the private preview." }, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  }
  let body: { messages?: UIMessage[]; panel?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-60) : [];
  const userCount = messages.filter((m) => m.role === "user").length;
  if (userCount === 0) return Response.json({ error: "Say what you'd like the desk to do." }, { status: 400 });
  if (userCount > MAX_USER_MESSAGES) {
    return Response.json({ error: `This session has used its ${MAX_USER_MESSAGES} messages. Reload to start a new one; the knobs still work.` }, { status: 429 });
  }
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    used = 0;
  }
  if (++used > DAILY_CAP) {
    return Response.json({ error: "The desk's agent is resting for today. The knobs still work." }, { status: 429 });
  }

  const result = streamText({
    model: MODEL,
    system: SYSTEM(panelLine(body.panel)),
    messages: await convertToModelMessages(messages),
    tools,
    maxOutputTokens: 400,
    abortSignal: req.signal,
  });
  return result.toUIMessageStreamResponse({
    onError: (e) => {
      const msg = e instanceof Error ? e.message : String(e);
      if (/oidc|auth|api key|401|403/i.test(msg)) return "The agent can't reach AI Gateway from this deployment (no OIDC token). The knobs still work.";
      return "The agent hit a model error. Try again; the knobs still work.";
    },
  });
}
