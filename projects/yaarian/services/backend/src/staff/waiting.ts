// T-051 H9a: what the alarm job asks, `node dist/staff/waiting.js`, beside the running server and with its settings. It
// prints one line of counts and ends: 0 no urgent report waits unopened, 1 some do, 2 it could not look (one fixed word).
// It only reads, and writes no staff log line: it shows nobody anything, and it runs every minute.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AccountId } from "@yaarian/shared";
import { Pool } from "pg";

import { transactWithin } from "../budget.js";
import { readConfig } from "../config.js";
import { one } from "../db.js";
import { ownIds, URGENT } from "./read.js";

const LOOK_BUDGET_MS = 2_000;

interface Counts { waiting: number; mine: number; oldest: number }

export async function urgentWaiting(pool: Pool, account?: string): Promise<{ line: string; code: 0 | 1 }> {
  const { waiting, mine, oldest } = await transactWithin(pool, LOOK_BUDGET_MS, async (db) => {
    await db.query("SET TRANSACTION READ ONLY");
    // Reports about the reader are apart: the staff command never shows them, so the alarm would never stop.
    return (await one<Counts>(db, `SELECT count(*) FILTER (WHERE target <> ALL($1))::int AS waiting,
        count(*) FILTER (WHERE target = ANY($1))::int AS mine,
        GREATEST(0, floor(extract(epoch FROM now() - min(created_at) FILTER (WHERE target <> ALL($1))) / 3600))::int
          AS oldest
      FROM reports WHERE closed_at IS NULL AND opened_at IS NULL AND category = ANY($2)`,
    [await ownIds(db, { staff: "", ...account !== undefined && { account } }), URGENT]))!;
  });
  return {
    line: `urgent_unopened=${waiting} oldest_hours=${waiting ? oldest : "none"} about_reader=${mine} `
      + `result=${waiting ? "waiting" : "ok"}`,
    code: waiting ? 1 : 0,
  };
}

const couldNotLook = (word: string) => {
  process.stderr.write(`${word}\n`);
  process.exitCode = 2;
};

async function main(): Promise<void> {
  if (process.argv.length > 2) return couldNotLook("usage");
  const { DEPLOY_ENV, STAFF_ACCOUNT: account } = process.env;
  let config;
  try {
    config = DEPLOY_ENV === undefined ? undefined : readConfig();
  } catch {
    config = undefined;
  }
  if (!config || (account !== undefined && !AccountId.safeParse(account).success)) return couldNotLook("settings_invalid");
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 1, connectionTimeoutMillis: 2_500 });
  // As createAppPool (F-T-053-256): a cut connection must not end the process in a raw error.
  pool.on("connect", (client) => client.on("error", () => undefined));
  pool.on("error", () => undefined);
  try {
    const { line, code } = await urgentWaiting(pool, account);
    process.stdout.write(`${line}\n`);
    process.exitCode = code;
  } catch (error) {
    couldNotLook(error instanceof Error && error.message === "staff_account_unknown" ? "unknown_account" : "look_failed");
  } finally {
    await pool.end();
  }
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// Exit 1 means "some wait", so a failure nobody caught must not end in it.
if (isMainModule()) main().catch(() => couldNotLook("look_failed"));
