import { eveChannel } from "eve/channels/eve";
import { attachmentError } from "eve/channels";
import { localDev, type AuthFn } from "eve/channels/auth";
import { getSessionFromRequest } from "../../lib/session";
import { ATTACHMENT_LIMITS, ATTACHMENT_SCHEME, pathFromRef } from "../../lib/attachments";
import { loadAttachment, ownsAttachment } from "../../lib/attachment-store";
import { parseModelHeaders } from "../../lib/models/select";

/**
 * Route auth for the agent. The agent is reachable only by a signed-in app
 * user: we verify the same session cookie the Next.js app issues, and map it
 * to a user principal whose workspaceId scopes the Third-Mind. `localDev()`
 * remains as the final fallback for local tooling (`eve dev`).
 */
function appSession(): AuthFn<Request> {
  return async (request) => {
    const session = await getSessionFromRequest(request);
    if (!session) return null; // skip; fall through to the next entry
    // The person's model pick travels per request; it is validated again against
    // the live catalog when the agent resolves its model, so it is only a hint here.
    const pick = parseModelHeaders(request.headers);
    return {
      authenticator: "app",
      principalId: session.userId,
      principalType: "user",
      attributes: {
        email: session.email,
        name: session.name,
        workspaceId: session.workspaceId,
        ...(pick.model ? { model: pick.model } : {}),
        ...(Object.keys(pick.params).length > 0 ? { modelParams: JSON.stringify(pick.params) } : {}),
      },
    };
  };
}

export default eveChannel({
  auth: [appSession(), localDev()],
  // Every staged file is re-checked by its real bytes and detected type.
  uploadPolicy: {
    maxBytes: Math.max(...Object.values(ATTACHMENT_LIMITS)),
    allowedMediaTypes: ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/*", "application/json"],
  },
  /**
   * Resolve `mstrmnd-att:` references from the composer. Only the workspace
   * that uploaded a file can attach it; anything else isn't ours (null), so
   * eve falls back to its default handling and the model sees a note.
   */
  async fetchFile(url, context) {
    if (!url.startsWith(ATTACHMENT_SCHEME)) return null;
    const pathname = pathFromRef(url);
    const workspaceId = context?.session.auth.current?.attributes?.workspaceId;
    if (!pathname || !ownsAttachment(pathname, typeof workspaceId === "string" ? workspaceId : null)) {
      throw attachmentError("This attachment belongs to another workspace or no longer exists.");
    }
    const file = await loadAttachment(pathname);
    if (!file) throw attachmentError("This attachment could not be found. Ask the person to attach it again.");
    return { bytes: file.bytes, mediaType: file.mediaType, filename: pathname.split("/").pop() };
  },
});
