import type { IconName } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  hint: string;
  icon: IconName;
}

export const NAV: NavItem[] = [
  { href: "/workspace", label: "Workspace", hint: "Control, chat and monitor in one place", icon: "flow" },
  { href: "/", label: "Command", hint: "Direct Maestro and the alliance", icon: "command" },
  { href: "/memory", label: "Third-Mind", hint: "Shared workspace memory", icon: "memory" },
  { href: "/runs", label: "Agents", hint: "Minds, stack and status", icon: "agents" },
  { href: "/dashboard", label: "Dashboard", hint: "System status, runs, errors, usage", icon: "activity" },
  { href: "/cockpit", label: "Cockpit", hint: "Board writeback drafts", icon: "cockpit" },
  { href: "/field", label: "Field", hint: "WebGPU field visual", icon: "field" },
  { href: "/lab", label: "Lab", hint: "Shader lab", icon: "lab" },
  // Feature-flagged (NEXT_PUBLIC_MSTRMND_PLUGINS=1, inlined at build time).
  ...(process.env.NEXT_PUBLIC_MSTRMND_PLUGINS === "1"
    ? [{ href: "/plugins", label: "Plugins", hint: "Connect agents and MCP tools", icon: "cube" as const }]
    : []),
];

export const STARTERS: { title: string; prompt: string; teaches: string }[] = [
  {
    title: "Map the alliance",
    prompt: "Summarize how the MSTRMND alliance is organized and who does what.",
    teaches: "Maestro answers directly from its roster.",
  },
  {
    title: "Research, then critique",
    prompt:
      "Research the top 3 agent-commerce trends this month, then have the Critic stress-test them.",
    teaches: "Watch Maestro delegate to Researcher and Critic.",
  },
  {
    title: "Remember something",
    prompt: "Remember that our weekly review is Fridays at 9am PT. Tag it 'rituals'.",
    teaches: "Writes a durable observation to the Third-Mind.",
  },
  {
    title: "Run code (approval)",
    prompt: "Write and run a short script that prints the first 10 Fibonacci numbers.",
    teaches: "execute_code pauses for your approval first.",
  },
];
