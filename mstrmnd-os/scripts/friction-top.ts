#!/usr/bin/env tsx
/**
 * pnpm friction:top --since 7d [--bot-ledger /workspace/ops/friction-ledger.jsonl] [--workspace <id>] [--json]
 *
 * Read-only triage view of the friction ledger. Merges Maestro's __friction/
 * observations for one workspace with the bot-team JSONL ledger by topic_key,
 * keeps open topics seen in the window, and prints the top 10 ranked by
 * count x recency (ties: human corrections first).
 *
 * Missing bot ledger: reported and skipped. Missing database: same as the
 * rest of Third-Mind. Locally with no DATABASE_URL it reads the file store;
 * on Vercel with no DATABASE_URL it fails closed with the DATABASE_URL error.
 */
import { existsSync, readFileSync } from "node:fs";
import {
  closeFrictionDb,
  coreRecords,
  formatRanked,
  frictionStore,
  parseBotLedger,
  parseSince,
  rankFriction,
  readFrictionEntries,
  type LedgerRecord,
} from "../agent/lib/friction";
import { resolveWorkspaceId } from "../lib/db";

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(name);
  if (i >= 0) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : undefined;
}

async function main() {
  const since = arg("--since") ?? "7d";
  const sinceMs = parseSince(since);
  const botLedger = arg("--bot-ledger");
  const workspace = resolveWorkspaceId(arg("--workspace") ?? process.env.FRICTION_WORKSPACE);
  const asJson = process.argv.includes("--json");
  const notes: string[] = [`workspace=${workspace}`];

  const records: LedgerRecord[] = [];
  let coreUnavailable = false;
  try {
    const entries = await readFrictionEntries(frictionStore(), workspace);
    records.push(...coreRecords(entries));
    notes.push(`core: ${entries.length} ledger topic(s)`);
  } catch (err) {
    coreUnavailable = true;
    notes.push(`core ledger unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (botLedger) {
    if (existsSync(botLedger)) {
      const parsed = parseBotLedger(readFileSync(botLedger, "utf8"));
      records.push(...parsed.records);
      notes.push(`bot ledger ${botLedger}: ${parsed.records.length} line(s)${parsed.skipped ? `, ${parsed.skipped} skipped as invalid` : ""}`);
    } else {
      notes.push(`bot ledger ${botLedger} not found; showing core entries only`);
    }
  }

  const top = rankFriction(records, { sinceMs, limit: 10 });
  if (asJson) console.log(JSON.stringify({ since, workspace, notes, top }, null, 2));
  else console.log(formatRanked(top, { since, notes }));
  await closeFrictionDb().catch(() => undefined);
  if (coreUnavailable && records.length === 0) process.exitCode = 1;
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : String(err));
  await closeFrictionDb().catch(() => undefined);
  process.exit(1);
});
