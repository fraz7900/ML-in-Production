import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
const url = new URL(readConfig({NODE_ENV:"test"}).DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
url.pathname="/postgres";
const db = new pg.Client({connectionString:url.href});
await db.connect();
try {
  await db.query("DROP DATABASE yaarian_f7fs_test");
  assert.equal((await db.query("SELECT 1 FROM pg_database WHERE datname='yaarian_f7fs_test'")).rowCount,0);
  writeFileSync("data/f7f-s/drop.log","yaarian_f7fs_test dropped and verified absent on 127.0.0.1\n");
} finally {
  await db.end();
}
