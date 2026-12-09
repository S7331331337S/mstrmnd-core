import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { blockBots } from "@/lib/bot-guard";
import {
  createArtifact,
  deleteArtifact,
  isArtifactKind,
  listArtifacts,
  updateArtifact,
  type ArtifactKind,
} from "@/lib/artifacts";
import { hasDatabase } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Artifacts for the current chat session, workspace-scoped to the signed-in
 * session. GET lists by `sessionId`; POST creates; PATCH updates (bumps the
 * version); DELETE removes. No secret values in any response.
 */

const MAX_TITLE = 200;
const MAX_CONTENT = 100_000;
const MAX_PATH = 512;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function checkDb() {
  if (!hasDatabase()) {
    return NextResponse.json({ error: "Artifacts are not configured on this deployment." }, { status: 503 });
  }
  return null;
}

function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max) return null;
  return trimmed;
}

function optCleanString(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > max) return null;
  return trimmed;
}

export async function GET(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const noDb = checkDb();
  if (noDb) return noDb;
  const sessionId = req.nextUrl.searchParams.get("sessionId");
  if (!sessionId) return bad("sessionId is required.");
  try {
    const artifacts = await listArtifacts(session.workspaceId, sessionId);
    return NextResponse.json({ artifacts });
  } catch (err) {
    console.error("[artifacts] list failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not list artifacts. Try again." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const noDb = checkDb();
  if (noDb) return noDb;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return bad("Expected a JSON body.");
  }
  const b = body as Record<string, unknown>;
  const sessionId = cleanString(b.sessionId, 256);
  if (!sessionId) return bad("sessionId is required.");
  if (!isArtifactKind(b.kind)) return bad("kind must be text, code, or sheet.");
  const title = cleanString(b.title, MAX_TITLE);
  if (!title) return bad("title is required (max 200 characters).");
  if (typeof b.content !== "string" || b.content.length > MAX_CONTENT) {
    return bad("content is required (max 100,000 characters).");
  }
  const sourcePath = b.sourcePath === "" ? undefined : optCleanString(b.sourcePath, MAX_PATH);
  if (sourcePath === null) return bad("sourcePath is too long (max 512 characters).");
  try {
    const artifact = await createArtifact(session.workspaceId, {
      sessionId,
      kind: b.kind as ArtifactKind,
      title,
      content: b.content,
      sourcePath: sourcePath ?? null,
    });
    return NextResponse.json({ artifact }, { status: 201 });
  } catch (err) {
    console.error("[artifacts] create failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not create the artifact. Try again." }, { status: 502 });
  }
}

export async function PATCH(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const noDb = checkDb();
  if (noDb) return noDb;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return bad("Expected a JSON body.");
  }
  const b = body as Record<string, unknown>;
  const id = cleanString(b.id, 64);
  if (!id) return bad("id is required.");
  const patch: { title?: string; content?: string; kind?: ArtifactKind; sourcePath?: string | null } = {};
  if (b.title !== undefined) {
    const title = cleanString(b.title, MAX_TITLE);
    if (!title) return bad("title is required (max 200 characters).");
    patch.title = title;
  }
  if (b.content !== undefined) {
    if (typeof b.content !== "string" || b.content.length > MAX_CONTENT) {
      return bad("content is too long (max 100,000 characters).");
    }
    patch.content = b.content;
  }
  if (b.kind !== undefined) {
    if (!isArtifactKind(b.kind)) return bad("kind must be text, code, or sheet.");
    patch.kind = b.kind as ArtifactKind;
  }
  if (b.sourcePath !== undefined) {
    if (b.sourcePath === "") {
      // Empty string clears the path.
      patch.sourcePath = null;
    } else {
      const sourcePath = optCleanString(b.sourcePath, MAX_PATH);
      if (sourcePath === null) return bad("sourcePath is too long (max 512 characters).");
      patch.sourcePath = sourcePath ?? null;
    }
  }
  if (Object.keys(patch).length === 0) return bad("Nothing to update.");
  try {
    const artifact = await updateArtifact(session.workspaceId, id, patch);
    if (!artifact) return NextResponse.json({ error: "Artifact not found." }, { status: 404 });
    return NextResponse.json({ artifact });
  } catch (err) {
    console.error("[artifacts] update failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not update the artifact. Try again." }, { status: 502 });
  }
}

export async function DELETE(req: NextRequest) {
  const blocked = await blockBots(req);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const noDb = checkDb();
  if (noDb) return noDb;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return bad("id is required.");
  try {
    const deleted = await deleteArtifact(session.workspaceId, id);
    if (!deleted) return NextResponse.json({ error: "Artifact not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("[artifacts] delete failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not delete the artifact. Try again." }, { status: 502 });
  }
}
