// Reviewer: lists test schemas that hold the accounts only my speed probes make (acct_few, acct_many). Read only.
import pg from "pg";
import { it } from "vitest";

import { readConfig } from "./config.js";

it("lists", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.pathname = "/yaarian_t009_test";
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const { rows } = await client.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite\\_%'");
  const mine: string[] = [];
  for (const { nspname } of rows) {
    const found = await client.query(`SELECT 1 FROM "${nspname}".accounts WHERE id IN ('acct_few', 'acct_many')`).catch(() => ({ rowCount: 0 }));
    if (found.rowCount) mine.push(nspname);
  }
  for (const name of mine) {
    const busy = await client.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = left($1, 63)", [name]);
    console.log("mine", name, "sessions", busy.rows[0].n);
  }
  console.log("schemas", rows.length, "mine", mine.length);
  await client.end();
}, 30_000);
