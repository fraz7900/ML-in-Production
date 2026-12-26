import assert from "node:assert/strict";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
import {createAppPool} from "../../projects/yaarian/services/backend/src/app.ts";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a9_test");
const url=new URL(readConfig().DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
url.pathname="/postgres";
const admin=createAppPool(url.href,1);
try {
  await admin.query("SET statement_timeout='240s'");
  const observer=createAppPool(url.href,1);
  const pid=(await admin.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  const tick=setInterval(async()=>{
    const status=await observer.query("SELECT wait_event_type,wait_event,cardinality(pg_blocking_pids(pid)) AS blockers FROM pg_stat_activity WHERE pid=$1",[pid]).catch(()=>undefined);
    console.log(status?.rows);
  },15000);
  try {
    await admin.query({text:"DROP DATABASE IF EXISTS yaarian_astra_a9_test",query_timeout:245000});
  } finally {clearInterval(tick);await observer.end();}
  assert.equal((await admin.query("SELECT 1 FROM pg_database WHERE datname='yaarian_astra_a9_test'")).rowCount,0);
  console.log("yaarian_astra_a9_test dropped");
} finally {await admin.end();}
