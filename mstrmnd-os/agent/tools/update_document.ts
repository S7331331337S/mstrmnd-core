import { defineTool } from "eve/tools";
import { z } from "zod";
import { updateArtifact } from "../../lib/artifacts";
import { hasDatabase } from "../../lib/db";
import { scopeFromCtx } from "../lib/scope";

/**
 * Update a document artifact created earlier in this session — new content,
 * a new title, a different kind, or a (changed) source path. Bumps the
 * artifact's version. The workspace comes from the tool context, never from
 * the model.
 */
export default defineTool({
  description:
    "Update a document artifact from this conversation: replace its content, retitle it, or change its kind or source path. Use the artifactId from the earlier create_document result (or the show_document card). The panel keeps the new version; don't repeat the full content in prose.",
  inputSchema: z.object({
    artifactId: z.string().trim().min(1).max(64).describe("Id of the artifact to update"),
    title: z.string().trim().min(1).max(200).optional().describe("New title"),
    content: z.string().max(100_000).optional().describe("New full content (replaces the old content)"),
    kind: z.enum(["text", "code", "sheet"]).optional().describe("New kind"),
    sourcePath: z
      .string()
      .trim()
      .max(512)
      .optional()
      .describe("Real file path this code artifact maps to (empty string clears it)"),
  }),
  async execute({ artifactId, title, content, kind, sourcePath }, ctx) {
    if (!hasDatabase()) {
      throw new Error("Artifacts need Postgres. Connect Neon/Postgres to this deployment before updating documents.");
    }
    const patch: { title?: string; content?: string; kind?: "text" | "code" | "sheet"; sourcePath?: string | null } = {};
    if (title !== undefined) patch.title = title;
    if (content !== undefined) patch.content = content;
    if (kind !== undefined) patch.kind = kind;
    if (sourcePath !== undefined) patch.sourcePath = sourcePath === "" ? null : sourcePath;
    if (Object.keys(patch).length === 0) {
      throw new Error("Nothing to update: pass a new title, content, kind, or sourcePath.");
    }
    const artifact = await updateArtifact(scopeFromCtx(ctx), artifactId, patch);
    if (!artifact) throw new Error(`No artifact ${artifactId} in this workspace.`);
    return {
      ui: "show_document",
      rendered: true,
      artifactId: artifact.id,
      spec: {
        title: artifact.title,
        kind: artifact.kind,
        content: artifact.content,
        artifactId: artifact.id,
        sourcePath: artifact.sourcePath ?? undefined,
        version: artifact.version,
      },
    };
  },
});
