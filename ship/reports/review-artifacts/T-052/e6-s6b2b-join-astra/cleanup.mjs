import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import assert from "node:assert/strict";
const client = new pg.Client({host:"127.0.0.1", port:5433, user:"yaarian", database:"postgres", connectionTimeoutMillis:5000});
await client.connect();
try {
  const names = "SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052ja_test','yaarian_t052ja_guard_test')";
  console.log("before", (await client.query(names)).rows);
  await client.query("DROP DATABASE IF EXISTS yaarian_t052ja_guard_test");
  await client.query("DROP DATABASE IF EXISTS yaarian_t052ja_test");
  const after = (await client.query(names)).rows;
  console.log("after", after);
  assert.deepEqual(after, []);
} finally {
  await client.end();
}
