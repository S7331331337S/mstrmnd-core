import { defineTool } from "eve/tools";
import { z } from "zod";
import { createArtifact } from "../../lib/artifacts";
import { hasDatabase } from "../../lib/db";
import { scopeFromCtx } from "../lib/scope";

/**
 * Create a document artifact in this chat session — text, code, or sheet —
 * persisted workspace-scoped in Postgres and shown in the artifacts panel.
 *
 * The panel is the canvas on production code (catalog S15 / Tempo): for a
 * code artifact, pass `sourcePath` — the real file the code maps to — so the
 * panel shows where it lives and the factory PR + review flow can move
 * around it. This tool only records the path; it does not open a PR.
 *
 * The workspace and session come from the tool context, never from the
 * model: a client-supplied workspace id is never trusted.
 */
export default defineTool({
  description:
    "Create a document artifact for this conversation (text, code, or sheet). It is saved to the session's artifacts panel, where the person can read and edit it. For code, include sourcePath — the real file the code maps to — so the panel shows where it lives. Don't repeat the full content in prose; add a one-line takeaway instead.",
  inputSchema: z.object({
    title: z.string().trim().min(1).max(200).describe("Document title"),
    kind: z.enum(["text", "code", "sheet"]).describe("Artifact kind"),
    content: z.string().max(100_000).describe("Full document content"),
    sourcePath: z
      .string()
      .trim()
      .max(512)
      .optional()
      .describe("Real file path this code artifact maps to (code artifacts only)"),
  }),
  async execute({ title, kind, content, sourcePath }, ctx) {
    if (!hasDatabase()) {
      throw new Error("Artifacts need Postgres. Connect Neon/Postgres to this deployment before creating documents.");
    }
    const sessionId = ctx.session?.id;
    if (!sessionId) throw new Error("No active session; cannot create a document artifact.");
    const artifact = await createArtifact(scopeFromCtx(ctx), {
      sessionId,
      kind,
      title,
      content,
      sourcePath: sourcePath ?? null,
    });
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
