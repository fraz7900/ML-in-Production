import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import assert from "node:assert/strict";
assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.YAARIAN_TEST_DATABASE, "yaarian_astra_a3_test");
const url = new URL(readConfig().DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
url.pathname = "/postgres";
const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis:2500 });
await client.connect();
try {
  await client.query("DROP DATABASE yaarian_astra_a3_test");
  const result = await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_astra_a3_test'");
  assert.equal(result.rowCount, 0);
  console.log("A3 test database absent");
} finally { await client.end(); }
