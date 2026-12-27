// Design Lab uses Vercel Authentication on Preview deployments.
// Missing, local, and Production environments are replay-only.
export function deskLiveChatEnabled(): boolean {
  return process.env.VERCEL === "1" && process.env.VERCEL_ENV === "preview";
}
