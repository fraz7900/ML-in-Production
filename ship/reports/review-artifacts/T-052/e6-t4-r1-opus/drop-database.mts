// Drops one of the two databases of the T-052 T4 Opus review, by its full name, and checks that it is gone.
import assert from "node:assert/strict";

import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const name = process.argv[2];
assert(name === "yaarian_t052t4o_test" || name === "yaarian_t052t4o_guard_test", "not a database of this review");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
url.pathname = "/postgres";
const admin = new pg.Pool({ connectionString: url.href, max: 1, statement_timeout: 600_000 });
try {
  const was = (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount;
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  assert.equal((await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount, 0);
  console.log(`${name} ${was ? "dropped" : "was never made"}, absent`);
} finally {
  await admin.end();
}
