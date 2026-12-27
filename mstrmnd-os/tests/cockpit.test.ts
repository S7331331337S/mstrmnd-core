import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadBoardAudit, loadPinnedRepos, loadSlackPulse } from "../lib/cockpit";

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

test("panes degrade independently when credentials are missing (#91 AC2)", async () => {
  const slack = await loadSlackPulse({});
  const gh = await loadPinnedRepos({});
  const audit = await loadBoardAudit();
  assert.equal(slack.state, "unavailable");
  assert.equal(gh.state, "unavailable");
  assert.equal(audit.state, "unavailable");
});

test("slack errors become an unavailable pane, not a throw", async () => {
  const pane = await loadSlackPulse({ COCKPIT_SLACK_TOKEN: "x" }, async () => json({ ok: false, error: "invalid_auth" }));
  assert.deepEqual(pane.state, "unavailable");
  assert.match(pane.state === "unavailable" ? pane.reason : "", /invalid_auth/);
  const thrown = await loadSlackPulse({ COCKPIT_SLACK_TOKEN: "x" }, async () => { throw new Error("net"); });
  assert.equal(thrown.state, "unavailable");
});

test("slack pulse maps recent messages with deep links", async () => {
  const pane = await loadSlackPulse({ COCKPIT_SLACK_TOKEN: "x" }, async (url) => {
    assert.match(url, /channel=C0BVARCNQDP/);
    return json({ ok: true, messages: [{ ts: "1.2", text: "ship it", user: "U1", reply_count: 3 }] });
  });
  assert.equal(pane.state, "ok");
  if (pane.state === "ok") {
    assert.equal(pane.items[0].replies, 3);
    assert.match(pane.items[0].link, /message_ts=1.2/);
  }
});

test("pinned repos report issues net of PRs and roll up CI", async () => {
  const pane = await loadPinnedRepos({ COCKPIT_GITHUB_TOKEN: "x", COCKPIT_PINNED_REPOS: "o/r" }, async (url) => {
    if (url.endsWith("/repos/o/r")) return json({ open_issues_count: 5, default_branch: "main" });
    if (url.includes("/pulls")) return json([{ number: 9, title: "pr", html_url: "u" }]);
    return json({ check_runs: [{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "failure" }] });
  });
  assert.equal(pane.state, "ok");
  if (pane.state === "ok") {
    assert.equal(pane.items[0].openIssues, 4);
    assert.equal(pane.items[0].ci, "failure");
  }
  const denied = await loadPinnedRepos({ COCKPIT_GITHUB_TOKEN: "x" }, async () => json({}, 401));
  assert.equal(denied.state, "unavailable");
});

test("cockpit stays read-only and session-gated", () => {
  const page = readFileSync(new URL("../app/(app)/cockpit/page.tsx", import.meta.url), "utf8");
  assert.equal(/<button|<form|method="post"|fetch\(/i.test(page), false);
  const layout = readFileSync(new URL("../app/(app)/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /if \(!session\) redirect\("\/sign-in"\)/);
});
