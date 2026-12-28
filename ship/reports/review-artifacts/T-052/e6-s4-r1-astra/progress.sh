set -eu
cd projects/yaarian/services/backend
unset DATABASE_URL REDIS_URL
node --input-type=module -e '
import {Client} from "pg";
import {readFileSync} from "node:fs";
const url = new URL(readFileSync("src/config.ts","utf8").match(/postgresql:\/\/[^"]+/)[0]);
if(url.hostname !== "127.0.0.1") throw Error("unexpected server");
url.pathname = "/yaarian_t052s4a_test";
const db=new Client({connectionString:url.href});
await db.connect();
try {
 console.log((await db.query("SELECT state,wait_event,count(*) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() GROUP BY 1,2")).rows);
 console.log((await db.query("SELECT count(*) FROM pg_namespace WHERE nspname LIKE $1",["suite_%"])).rows);
} finally {await db.end()}
'
ps -eo pid,ppid,etimes,comm | grep -E "vitest|node" | tail -25
