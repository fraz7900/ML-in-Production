// Makes and drops committed schemas with a table, an index and a view as fast as one connection goes, and watches for sessions
// that wait for a lock in this database.
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const url = new URL(readConfig().DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("only the local database");
url.searchParams.delete("options");
url.pathname = "/yaarian_t052s1r3o_test";
const pool = new Pool({ connectionString: url.href, max: 2 });
const end = Date.now() + Number(process.argv[2]) * 1000;
let made = 0;
let looks = 0;
let waits = 0;
let mostLocks = 0;
const waiting = new Set<string>();
async function churn() {
  while (Date.now() < end) {
    const name = `suite_churn_${made++ % 3}`;
    await pool.query(`CREATE SCHEMA ${name}`);
    await pool.query(`CREATE TABLE ${name}.t (id int PRIMARY KEY, note text)`);
    await pool.query(`CREATE VIEW ${name}.v AS SELECT id FROM ${name}.t`);
    await pool.query(`DROP SCHEMA ${name} CASCADE`);
  }
}
async function watch() {
  while (Date.now() < end) {
    const { rows } = await pool.query("SELECT left(query, 90) AS query FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    const locks = await pool.query("SELECT max(n)::int AS n FROM (SELECT count(*) AS n FROM pg_locks WHERE locktype = 'relation' GROUP BY pid) AS held");
    mostLocks = Math.max(mostLocks, locks.rows[0].n ?? 0);
    looks++;
    waits += rows.length;
    for (const row of rows) waiting.add(row.query.replace(/\s+/g, " "));
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
try {
  await Promise.all([churn(), watch()]);
  console.log(JSON.stringify({ schemasMade: made, looks, waits, mostRelationLocksOfOneSession: mostLocks, waiting: [...waiting] }));
} finally {
  await pool.end();
}
