// Finds, and only by full name drops, the schemas that my own two hung runs (09:04 and 09:05) left behind.
import { Pool } from "pg";
import { it } from "vitest";

import { readConfig } from "@src/config.js";

it("lists", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.pathname = "/yaarian_t009_test";
  const pool = new Pool({ connectionString: url.href });
  for (const name of (process.env.MINE ?? "").split(",").filter((entry) => /^suite_[a-z0-9_]+$/.test(entry))) {
    await pool.query(`DROP SCHEMA ${name} CASCADE`);
    await pool.query("DELETE FROM public.suite_lock_block WHERE schema_name = $1", [name]);
    console.log(`DROPPED ${name}`);
  }
  const { rows } = await pool.query<{ nspname: string }>("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite\\_%' OR nspname LIKE 't051opus%' ORDER BY oid DESC LIMIT 14");
  for (const { nspname } of rows) {
    const about = await pool.query(`SELECT (SELECT max(filename) FROM ${nspname}.schema_migrations) AS last, (SELECT max(t::text) FROM ${nspname}.schema_migrations t) AS line,
      (SELECT json_agg(b) FROM public.suite_lock_block b WHERE b.schema_name = '${nspname}') AS lease,(pg_stat_file(pg_relation_filepath('${nspname}.schema_migrations'))).modification AS made,
      (SELECT string_agg(handle, ' ') FROM (SELECT handle FROM ${nspname}.accounts LIMIT 3) a) AS handles,
      (SELECT count(*)::int FROM pg_stat_activity WHERE application_name = left('${nspname}', 63)) AS connections`).catch((error) => ({ rows: [String(error)] }));
    console.log(`LEFT ${nspname} ${JSON.stringify(about.rows[0])}`);
  }
  await pool.end();
});
