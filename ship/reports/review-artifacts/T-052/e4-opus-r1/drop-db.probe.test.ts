// Last step: drops the reviewer's own database, yaarian_e4opus_test, by its full name. Without FORCE: a session in it stops the drop.
import { Pool } from "pg";
import { expect, it } from "vitest";

import { readConfig } from "@src/config.js";

it("drops yaarian_e4opus_test only", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  const own = new URL(url.href);
  own.pathname = "/yaarian_e4opus_test";
  const inside = new Pool({ connectionString: own.href, connectionTimeoutMillis: 2500 });
  const { rows } = await inside.query("SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'");
  await inside.end();
  process.stderr.write(`SCHEMAS LEFT ${JSON.stringify(rows.map((row) => row.nspname))}\n`);
  const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  await admin.query("DROP DATABASE yaarian_e4opus_test");
  const left = await admin.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_e4opus_test'");
  await admin.end();
  process.stderr.write(`LEFT ${left.rowCount}\n`);
  expect(left.rowCount).toBe(0);
});
