/**
 * Built-in plugin catalog. MCP-first: every "tool" entry is a real remote MCP
 * server (Streamable HTTP) with a documented endpoint. "agent" entries are
 * other agents (Grok Bot, Muse, Dots, coding agents) and describe the real,
 * documented direction(s) they can connect in. Anything without a documented
 * path is `comingSoon` with the reason; nothing is faked.
 *
 * Sources for every entry are in docs/plugins.md.
 */

export type PluginAuth =
  /** Public server, no credential. */
  | "none"
  /** User pastes a token; sent as `Authorization: Bearer`. Encrypted at rest. */
  | "bearer"
  /** Per-user OAuth through a Vercel Connect connector attached to the project. */
  | "connect";

export interface ToolPlugin {
  kind: "tool";
  id: string;
  name: string;
  vendor: string;
  description: string;
  url: string;
  auth: PluginAuth[];
  /** Vercel Connect connector UID, when `auth` includes "connect". */
  connector?: string;
  tokenHint?: string;
  docs: string;
  /** Default approval for this server's tools. */
  approval: "always" | "once" | "never";
}

export interface AgentDirection {
  /** inbound: the agent calls MSTRMND (our MCP channel). outbound: MSTRMND sends work to the agent. */
  direction: "inbound" | "outbound";
  available: boolean;
  how: string;
  /** Why it isn't available yet (when `available` is false). */
  blocker?: string;
}

export interface AgentPlugin {
  kind: "agent";
  id: string;
  name: string;
  vendor: string;
  description: string;
  directions: AgentDirection[];
  docs: string[];
}

export type CatalogEntry = ToolPlugin | AgentPlugin;

export const AGENTS: AgentPlugin[] = [
  {
    kind: "agent",
    id: "grok-bot",
    name: "Grok Bot",
    vendor: "xAI",
    description: "xAI's always-on agent with its own cloud computer, routines and Connect apps.",
    directions: [
      {
        direction: "inbound",
        available: true,
        how: "Create an agent key below, then in Grok Bot: Connect apps → Add a custom connector → Remote HTTPS, paste the MSTRMND MCP URL and an `Authorization: Bearer <key>` header.",
      },
      {
        direction: "outbound",
        available: true,
        how: "Ask your Bot for a routine with a Webhook trigger, then paste its URL and key here. Maestro can hand work to the Bot; the Bot posts its answer back to a per-connection reply URL.",
      },
    ],
    docs: ["https://docs.grok.com/grok-bot/mcp", "https://docs.grok.com/grok-bot/routine-triggers"],
  },
  {
    kind: "agent",
    id: "muse",
    name: "Meta Muse",
    vendor: "Meta",
    description: "Meta's personal agent. Muse Code (terminal) speaks MCP natively; the consumer app builds custom connectors.",
    directions: [
      {
        direction: "inbound",
        available: true,
        how: "Muse Code: add the MSTRMND MCP URL to `mcpServers` in ~/.config/muse/settings.json with the bearer header. Muse app: ask Muse to build a custom connector for the MCP URL and enter the agent key in its secure credential prompt.",
      },
      {
        direction: "outbound",
        available: false,
        how: "",
        blocker: "Meta documents no public API or webhook to send a task to a Muse agent.",
      },
    ],
    docs: [
      "https://dev.meta.ai/docs/muse-code/extending",
      "https://www.meta.com/help/artificial-intelligence/1687253048996149/",
    ],
  },
  {
    kind: "agent",
    id: "dots",
    name: "ChatGPT Dots",
    vendor: "OpenAI",
    description: "OpenAI's always-on ChatGPT agent. Uses the MCP plugins installed on your ChatGPT account.",
    directions: [
      {
        direction: "inbound",
        available: false,
        how: "",
        blocker: "ChatGPT custom MCP plugins accept OAuth or no auth, not a static bearer header. Needs an OAuth authorization server on MSTRMND (planned).",
      },
      {
        direction: "outbound",
        available: false,
        how: "",
        blocker: "No public Dots API. A dot can be woken only through MCP Events from a plugin it subscribed to.",
      },
    ],
    docs: [
      "https://developers.openai.com/api/docs/guides/custom-mcp-server",
      "https://developers.openai.com/plugins/build/mcp-events",
    ],
  },
  {
    kind: "agent",
    id: "coding-agents",
    name: "Claude Code · Cursor · Codex",
    vendor: "Any MCP client",
    description: "Any MCP client that can send a header can hand long-running work to Maestro.",
    directions: [
      {
        direction: "inbound",
        available: true,
        how: "Add the MSTRMND MCP URL as a Streamable HTTP server with `Authorization: Bearer <agent key>`. Tools: agent_start, agent_get, agent_update, agent_cancel.",
      },
    ],
    docs: ["https://modelcontextprotocol.io/specification/2025-11-25/basic/transports"],
  },
];

export const TOOLS: ToolPlugin[] = [
  {
    kind: "tool",
    id: "vgpu",
    name: "vgpu",
    vendor: "vgpu.sh",
    description: "WebGPU / WGSL docs and examples.",
    url: "https://vgpu.sh/api/mcp",
    auth: ["none"],
    docs: "https://vgpu.sh/docs/mcp",
    approval: "never",
  },
  {
    kind: "tool",
    id: "context7",
    name: "Context7",
    vendor: "Upstash",
    description: "Up-to-date library and framework docs for any package.",
    url: "https://mcp.context7.com/mcp",
    auth: ["none", "bearer"],
    tokenHint: "Optional Context7 API key for higher limits",
    docs: "https://github.com/upstash/context7",
    approval: "never",
  },
  {
    kind: "tool",
    id: "deepwiki",
    name: "DeepWiki",
    vendor: "Cognition",
    description: "Ask questions about any public GitHub repository.",
    url: "https://mcp.deepwiki.com/mcp",
    auth: ["none"],
    docs: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
    approval: "never",
  },
  {
    kind: "tool",
    id: "github",
    name: "GitHub",
    vendor: "GitHub",
    description: "Repos, issues, pull requests and Actions.",
    url: "https://api.githubcopilot.com/mcp/",
    auth: ["bearer"],
    tokenHint: "Fine-grained personal access token",
    docs: "https://github.com/github/github-mcp-server",
    approval: "always",
  },
  {
    kind: "tool",
    id: "huggingface",
    name: "Hugging Face",
    vendor: "Hugging Face",
    description: "Search models, datasets, papers and Spaces.",
    url: "https://huggingface.co/mcp",
    auth: ["bearer", "none"],
    tokenHint: "Hugging Face access token (read)",
    docs: "https://huggingface.co/settings/mcp",
    approval: "once",
  },
  {
    kind: "tool",
    id: "stripe",
    name: "Stripe",
    vendor: "Stripe",
    description: "Customers, payments, invoices and docs search.",
    url: "https://mcp.stripe.com",
    auth: ["bearer"],
    tokenHint: "Restricted API key (rk_…), least privilege",
    docs: "https://docs.stripe.com/mcp",
    approval: "always",
  },
  {
    kind: "tool",
    id: "supabase",
    name: "Supabase",
    vendor: "Supabase",
    description: "Projects, SQL, logs and docs.",
    url: "https://mcp.supabase.com/mcp?read_only=true",
    auth: ["bearer"],
    tokenHint: "Personal access token (read-only mode)",
    docs: "https://supabase.com/docs/guides/getting-started/mcp",
    approval: "always",
  },
  {
    kind: "tool",
    id: "linear",
    name: "Linear",
    vendor: "Linear",
    description: "Issues, projects, cycles and comments.",
    url: "https://mcp.linear.app/mcp",
    auth: ["connect", "bearer"],
    connector: "oauth/linear",
    tokenHint: "Linear personal API key",
    docs: "https://linear.app/docs/mcp",
    approval: "always",
  },
  {
    kind: "tool",
    id: "notion",
    name: "Notion",
    vendor: "Notion",
    description: "Search and edit pages and databases.",
    url: "https://mcp.notion.com/mcp",
    auth: ["connect"],
    connector: "oauth/notion",
    docs: "https://developers.notion.com/docs/mcp",
    approval: "always",
  },
  {
    kind: "tool",
    id: "vercel",
    name: "Vercel",
    vendor: "Vercel",
    description: "Projects, deployments, logs and docs.",
    url: "https://mcp.vercel.com",
    auth: ["connect"],
    connector: "oauth/vercel",
    docs: "https://vercel.com/docs/mcp/vercel-mcp",
    approval: "always",
  },
];

export const CATALOG: CatalogEntry[] = [...AGENTS, ...TOOLS];

export function findTool(id: string): ToolPlugin | undefined {
  return TOOLS.find((t) => t.id === id);
}
