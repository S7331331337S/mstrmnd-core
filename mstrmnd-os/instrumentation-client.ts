import { initBotId } from "botid/client/core";

/**
 * Vercel BotID: attaches an invisible challenge token to browser fetches on
 * these routes; lib/bot-guard.ts verifies it server-side. Keep in sync with
 * BOT_PROTECTED there.
 */
initBotId({
  protect: [
    { path: "/api/auth/signin", method: "POST" },
    { path: "/api/auth/signup", method: "POST" },
    { path: "/api/early-access", method: "POST" },
    { path: "/api/third-mind", method: "POST" },
    { path: "/api/attachments", method: "POST" },
    { path: "/api/plugins", method: "POST" },
    { path: "/api/plugins/keys", method: "POST" },
  ],
});
