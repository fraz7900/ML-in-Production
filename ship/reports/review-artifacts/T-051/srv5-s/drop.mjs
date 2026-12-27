import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import {readFileSync} from "node:fs";
const local=readFileSync("services/backend/src/config.ts","utf8").match(/database.default\("([^"]+)"/)[1];
const db=new URL(local);
if(db.hostname!=="127.0.0.1"||db.port!=="5432")throw new Error("local test server required");
db.pathname="/postgres";
const c=new pg.Client({connectionString:db.href,connectionTimeoutMillis:2500});
await c.connect();
try {
  console.log("active connections", (await c.query("SELECT count(*) FROM pg_stat_activity WHERE datname='yaarian_srv5s_test'")).rows);
  await c.query("DROP DATABASE yaarian_srv5s_test");
  const count=(await c.query("SELECT 1 FROM pg_database WHERE datname='yaarian_srv5s_test'")).rowCount;
  console.log("Dropped yaarian_srv5s_test, rows left:",count);
  if(count)process.exitCode=1;
} finally { await c.end(); }
