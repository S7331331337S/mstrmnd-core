import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { recordUse, usedToday } from "../lib/board-budget";

const DB_KEYS = [
  "MSTRMND_HOME",
] as const;

describe("recordUse", () => {
  const prior: Record<string, string | undefined> = {};
  let home = "";

  before(async () => {
    for (const key of DB_KEYS) {
      prior[key] = process.env[key];
    }
    home = await mkdtemp(path.join(tmpdir(), "board-budget-"));
    process.env.MSTRMND_HOME = home;
  });

  after(async () => {
    for (const key of DB_KEYS) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
    if (home) await rm(home, { recursive: true, force: true });
  });

  it("increments the durable ledger when the filesystem is writable", async () => {
    const workspaceId = "ws_writable";
    assert.equal(await usedToday(workspaceId), 0);
    const first = await recordUse(workspaceId);
    const second = await recordUse(workspaceId);
    assert.equal(first, 1);
    assert.equal(second, 2);
    assert.equal(await usedToday(workspaceId), 2);
    const raw = await readFile(path.join(home, "board-budget.json"), "utf8");
    assert.match(raw, /ws_writable/);
  });

  it("does not throw when the write fails on a read-only directory", async () => {
    const workspaceId = "ws_readonly";
    const first = await recordUse(workspaceId);
    assert.equal(first, 1);
    assert.equal(await usedToday(workspaceId), 1);

    // Existing files can still be overwritten if only the directory is
    // read-only; lock both the ledger and its parent (EROFS/EACCES).
    const ledgerPath = path.join(home, "board-budget.json");
    await chmod(ledgerPath, 0o444);
    await chmod(home, 0o555);
    const logs: unknown[][] = [];
    const original = console.info;
    console.info = (...args: unknown[]) => {
      logs.push(args);
    };
    try {
      const next = await recordUse(workspaceId);
      assert.equal(next, 2, "the in-memory next count is still returned");
      assert.equal(await usedToday(workspaceId), 1, "the durable ledger is unchanged");
      assert.ok(
        logs.some((args) => String(args[0]).includes("[board-budget] recordUse")),
        "the failed write is logged like writeBoardAudit",
      );
    } finally {
      console.info = original;
      await chmod(home, 0o755);
      await chmod(ledgerPath, 0o644);
    }
  });
});
