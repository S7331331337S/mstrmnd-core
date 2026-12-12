/**
 * Read-only data for /cockpit (#91). Each pane loads independently and
 * degrades to an explicit "unavailable" state when its source or credential
 * is missing, so one broken source never blanks the whole view.
 * Nothing here writes, posts, approves, or merges.
 */

export type Pane<T> =
  | { state: "ok"; items: T[]; source: string }
  | { state: "unavailable"; reason: string; source: string };

export type Env = Record<string, string | undefined>;
type Fetch = (url: string, init?: { headers?: Record<string, string>; cache?: "no-store" }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const DEFAULT_SLACK_CHANNEL = "C0BVARCNQDP"; // #mstrmnd-mastermind
export const DEFAULT_PINNED_REPOS = ["S7331331337S/mstrmnd-core", "S7331331337S/mstrmnd-alliance"];

export type SlackItem = { ts: string; text: string; user: string; replies: number; link: string };
export type RepoItem = {
  repo: string;
  openIssues: number;
  openPulls: { number: number; title: string; url: string }[];
  ci: "success" | "failure" | "pending" | "unknown";
};
export type AuditItem = { at: string; action: string; allowed: boolean };

function unavailable(source: string, reason: string): Pane<never> {
  return { state: "unavailable", reason, source };
}

export async function loadSlackPulse(env: Env, fetcher: Fetch = fetch as unknown as Fetch): Promise<Pane<SlackItem>> {
  const source = "Slack #mstrmnd-mastermind";
  const token = env.COCKPIT_SLACK_TOKEN || env.SLACK_BOT_TOKEN;
  if (!token) return unavailable(source, "COCKPIT_SLACK_TOKEN is not configured.");
  const channel = env.COCKPIT_SLACK_CHANNEL || DEFAULT_SLACK_CHANNEL;
  try {
    const res = await fetcher(`https://slack.com/api/conversations.history?channel=${encodeURIComponent(channel)}&limit=8`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const body = (await res.json()) as { ok?: boolean; error?: string; messages?: { ts: string; text?: string; user?: string; reply_count?: number }[] };
    if (!res.ok || !body.ok) return unavailable(source, `Slack returned ${body.error ?? res.status}.`);
    const items = (body.messages ?? []).map((m) => ({
      ts: m.ts,
      text: (m.text ?? "").slice(0, 280),
      user: m.user ?? "unknown",
      replies: m.reply_count ?? 0,
      link: `https://slack.com/app_redirect?channel=${channel}&message_ts=${m.ts}`,
    }));
    return { state: "ok", items, source };
  } catch {
    return unavailable(source, "Slack could not be reached.");
  }
}

function rollup(states: string[]): RepoItem["ci"] {
  if (states.length === 0) return "unknown";
  if (states.some((s) => s === "failure" || s === "timed_out" || s === "cancelled" || s === "action_required")) return "failure";
  if (states.some((s) => s === "pending" || s === "queued" || s === "in_progress" || s === null || s === "")) return "pending";
  return "success";
}

export async function loadPinnedRepos(env: Env, fetcher: Fetch = fetch as unknown as Fetch): Promise<Pane<RepoItem>> {
  const source = "GitHub REST";
  const token = env.COCKPIT_GITHUB_TOKEN || env.GITHUB_TOKEN;
  if (!token) return unavailable(source, "COCKPIT_GITHUB_TOKEN is not configured.");
  const repos = (env.COCKPIT_PINNED_REPOS?.split(",").map((r) => r.trim()).filter(Boolean)) ?? DEFAULT_PINNED_REPOS;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  try {
    const items = await Promise.all(
      repos.map(async (repo): Promise<RepoItem> => {
        const [repoRes, pullsRes] = await Promise.all([
          fetcher(`https://api.github.com/repos/${repo}`, { headers, cache: "no-store" }),
          fetcher(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=10`, { headers, cache: "no-store" }),
        ]);
        if (!repoRes.ok || !pullsRes.ok) throw new Error(`GitHub ${repoRes.status}/${pullsRes.status} for ${repo}`);
        const meta = (await repoRes.json()) as { open_issues_count: number; default_branch: string };
        const pulls = (await pullsRes.json()) as { number: number; title: string; html_url: string }[];
        const checksRes = await fetcher(`https://api.github.com/repos/${repo}/commits/${meta.default_branch}/check-runs?per_page=50`, { headers, cache: "no-store" });
        const checks = checksRes.ok ? ((await checksRes.json()) as { check_runs: { status: string; conclusion: string | null }[] }).check_runs : [];
        return {
          repo,
          // GitHub counts open PRs inside open_issues_count.
          openIssues: Math.max(0, meta.open_issues_count - pulls.length),
          openPulls: pulls.map((p) => ({ number: p.number, title: p.title, url: p.html_url })),
          ci: rollup(checks.map((c) => (c.status === "completed" ? c.conclusion ?? "" : c.status))),
        };
      }),
    );
    return { state: "ok", items, source };
  } catch (err) {
    return unavailable(source, (err as Error).message || "GitHub could not be reached.");
  }
}

/**
 * Board audit lives in a best-effort JSONL file today (lib/board-audit.ts),
 * which is not readable on Vercel. Until the durable store lands (#65 / v1.1),
 * this pane always reports its explicit unavailable state.
 */
export async function loadBoardAudit(): Promise<Pane<AuditItem>> {
  return unavailable("Board audit", "No durable Board audit store yet (#65). Writeback status shows the example draft only.");
}
