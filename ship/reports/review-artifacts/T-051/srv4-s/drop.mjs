import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
const {Pool}=createRequire(new URL("../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_srv4s_test");
const url=new URL(readConfig().DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.port,"5432");
url.pathname="/postgres";
const admin=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});
try {
  const clients=await admin.query("SELECT 1 FROM pg_stat_activity WHERE datname='yaarian_srv4s_test'");
  assert.equal(clients.rowCount,0);
  await admin.query("DROP DATABASE yaarian_srv4s_test");
  const check=await admin.query("SELECT 1 FROM pg_database WHERE datname='yaarian_srv4s_test'");
  assert.equal(check.rowCount,0);
  console.log("yaarian_srv4s_test had zero connections, dropped and verified absent");
} finally {
  await admin.end();
}
