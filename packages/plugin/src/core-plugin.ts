import * as z from "zod";
import { assembleContext, listAgentSpecs } from "@mstrmnd/intelligence-core";
import type { MemoryNode } from "@mstrmnd/schemas";
import {
  CORE_PLUGIN_ID,
  PluginToolError,
  defineTool,
  defineTrustedPlugin,
  type TrustedHandle,
} from "./define";

function snippet(node: MemoryNode, max = 300): string {
  if (!node.content) return "";
  return node.content.length <= max ? node.content : node.content.slice(0, max) + "…";
}

function trustedRuntime(trusted: TrustedHandle | undefined) {
  if (!trusted) throw new PluginToolError("core tool invoked without a trusted handle");
  return trusted.runtime;
}

/** Built-in MSTRMND capabilities, defined once for every host. */
export const corePlugin = defineTrustedPlugin({
  id: CORE_PLUGIN_ID,
  version: "0.2.0",
  description: "Operator Zero memory, context, workspace, and policy-gated runs.",
  tools: [
    defineTool({
      name: "search_memory",
      effect: "read",
      tags: ["memory"],
      description:
        "Search personal memory from your Obsidian vault by keyword. Returns matching notes with title, id, tags, snippet, scope, and provenance.",
      input: {
        query: z.string().describe("Search query — matches titles, tags, and note body"),
        limit: z.number().int().min(1).max(50).optional().describe("Max results to return (default 10)"),
      },
      handler: ({ query, limit = 10 }, ctx) => {
        const results = ctx.memory.search(query, limit).map((m) => ({
          id: m.id,
          title: m.title,
          tags: m.relationships,
          snippet: snippet(m),
          scope: {
            organizationId: m.scope.organizationId,
            workspaceId: m.scope.workspaceId,
            userId: m.scope.userId,
          },
          provenance: {
            source: m.provenance.source,
            adapter: m.provenance.adapter,
            sourcePath: m.provenance.sourcePath,
          },
        }));
        return { query, count: results.length, results };
      },
    }),
    defineTool({
      name: "get_note",
      effect: "read",
      tags: ["memory"],
      description:
        "Retrieve a full note from memory by relative path (e.g. 20-Areas/Business.md) or title.",
      input: { id: z.string().describe("Note relative path or title") },
      handler: ({ id }, ctx) => {
        const note = ctx.memory.get(id);
        if (!note) throw new PluginToolError("not found", { id });
        return {
          id: note.id,
          title: note.title,
          tags: note.relationships,
          content: note.content ?? "",
          scope: note.scope,
          provenance: note.provenance,
        };
      },
    }),
    defineTool({
      name: "get_identity",
      effect: "read",
      tags: ["context"],
      description:
        "Return the user's identity profile — values, interests, creative patterns, and preferences — loaded from identity.md in the vault.",
      input: {},
      handler: (_input, ctx) => ({ status: "ready", identity: ctx.identity }),
    }),
    defineTool({
      name: "get_context",
      effect: "read",
      tags: ["context", "doctrine"],
      description:
        "Return the assembled Operator Zero ContextPack — company, operator, business, identity, doctrine ref, and memory hits.",
      input: {
        memoryQuery: z.string().optional().describe("Optional keyword query to include memory hits"),
      },
      handler: async ({ memoryQuery }, ctx, trusted) => {
        if (!memoryQuery?.trim()) return { status: "ready", context: ctx.context };
        const runtime = trustedRuntime(trusted);
        const pack = await assembleContext({
          vaultPath: runtime.config.vaultPath,
          repoRoot: runtime.config.repoRoot,
          memory: runtime.memory,
          memoryQuery,
        });
        return { status: "ready", context: pack };
      },
    }),
    defineTool({
      name: "list_workspace",
      effect: "read",
      tags: ["workspace"],
      description:
        "List files and folders under a workspace mount (default: vault). Paths are mount-relative; escapes are denied.",
      input: {
        mountId: z.string().optional().describe("Mount id (default: vault)"),
        path: z.string().optional().describe("Mount-relative directory path (default: root)"),
      },
      handler: async ({ mountId, path }, ctx) => {
        const id = mountId ?? ctx.workspace.defaultMountId();
        const nodes = await ctx.workspace.list(id, path ?? "");
        return {
          mountId: id,
          path: path ?? "",
          count: nodes.length,
          nodes: nodes.map((n) => ({ path: n.path, kind: n.kind, name: n.name, size: n.size })),
        };
      },
    }),
    defineTool({
      name: "read_file",
      effect: "read",
      tags: ["workspace"],
      description: "Read a text file from a workspace mount (size-capped). Path escapes are denied.",
      input: {
        path: z.string().describe("Mount-relative file path"),
        mountId: z.string().optional().describe("Mount id (default: vault)"),
        maxBytes: z.number().int().positive().optional(),
      },
      handler: async ({ path, mountId, maxBytes }, ctx) => {
        const id = mountId ?? ctx.workspace.defaultMountId();
        const file = await ctx.workspace.read(id, path, maxBytes);
        return { mountId: id, ...file };
      },
    }),
    defineTool({
      name: "write_file",
      effect: "stage",
      tags: ["workspace", "approval"],
      description:
        "Stage a workspace write as a draft under .mstrmnd/drafts/. Returns a draft id. Does not publish to the target path — call approve_write after the operator reviews the draft. Path escapes are denied.",
      input: {
        path: z.string().describe("Mount-relative publish target"),
        content: z.string().describe("Proposed file contents"),
        mountId: z.string().optional().describe("Mount id (default: vault)"),
      },
      handler: async ({ path, content, mountId }, ctx) => {
        const draft = await ctx.workspace.stageDraft(mountId ?? "vault", path, content);
        return {
          status: "awaiting_approval",
          draftId: draft.id,
          mountId: draft.mountId,
          targetPath: draft.targetPath,
          draftPath: draft.draftPath,
          bytes: draft.bytes,
          message:
            "Draft staged. Target not written. Call approve_write with this draftId after human review.",
        };
      },
    }),
    defineTool({
      name: "approve_write",
      effect: "approve",
      tags: ["workspace", "approval"],
      description:
        "Publish a staged workspace draft to its target path. This is the human-approval step — the vault target is not mutated until this tool runs.",
      input: { draftId: z.string().describe("Draft id returned by write_file") },
      handler: async ({ draftId }, _ctx, trusted) => {
        const published = await trustedRuntime(trusted).workspace.publishDraft(draftId);
        return { status: "published", draftId, path: published.path, bytes: published.bytes };
      },
    }),
    defineTool({
      name: "list_agents",
      effect: "read",
      tags: ["agents"],
      description: "List registered agent specs (parent and sub-agents).",
      input: {},
      handler: () => ({ agents: listAgentSpecs() }),
    }),
    defineTool({
      name: "run_agent",
      effect: "run",
      tags: ["agents", "orchestrator"],
      description:
        "Create and dispatch an orchestrator run (default operator-agent). Requires MSTRMND_MODEL_PROVIDER to be configured (no default): gateway (keyless Vercel AI Gateway), openai / openai-compatible, or echo (only under NODE_ENV=test or MSTRMND_ALLOW_ECHO=1).",
      input: {
        goal: z.string().describe("Run goal"),
        agentId: z.string().optional().describe("Agent id (default: operator-agent)"),
        dryRun: z.boolean().optional().describe("If true, do not persist run/audit files"),
      },
      handler: async ({ goal, agentId = "operator-agent", dryRun = false }, _ctx, trusted) => {
        // No writeApprover: the orchestrator defaults to denyApprover, so a run
        // reached through any plugin transport stages drafts but never publishes.
        const orch = trustedRuntime(trusted).createOrchestrator({ dryRun });
        const finished = await orch.dispatch(orch.createRun(agentId, goal));
        return {
          runId: finished.runId,
          status: finished.status,
          doctrineRef: finished.doctrineRef,
          resultSummary: finished.resultSummary,
          steps: finished.steps.length,
          error: finished.error,
        };
      },
    }),
  ],
});

export const CORE_TOOL_NAMES = corePlugin.tools.map((t) => t.name);
