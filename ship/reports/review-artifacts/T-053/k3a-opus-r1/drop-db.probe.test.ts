// Last step: drops the reviewer's own database, yaarian_k3a_opus, by its full name. Without FORCE: a session in it stops the drop.
import { Pool } from "pg";
import { expect, it } from "vitest";

import { readConfig } from "@src/config.js";

it("drops yaarian_k3a_opus only", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  const own = new URL(url.href);
  own.pathname = "/yaarian_k3a_opus";
  const inside = new Pool({ connectionString: own.href, connectionTimeoutMillis: 2500 });
  const { rows } = await inside.query("SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'");
  await inside.end();
  process.stderr.write(`SCHEMAS LEFT ${JSON.stringify(rows.map((row) => row.nspname))}\n`);
  const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  await admin.query("DROP DATABASE yaarian_k3a_opus");
  const left = await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_k3a_opus%'");
  await admin.end();
  expect(left.rowCount).toBe(0);
});
