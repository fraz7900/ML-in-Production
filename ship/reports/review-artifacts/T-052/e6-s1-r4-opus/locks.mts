// tsx locks.mts until-held|until-free|hold <guard database> [seconds]
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const [command, name = "", seconds = "0"] = process.argv.slice(2);
if (!/^yaarian_t052s1r4o[a-z0-9_]*_test$/.test(name)) throw new Error("not my database");
const url = new URL(readConfig({ ...process.env, DEPLOY_ENV: "test" }).DATABASE_URL);
url.pathname = command === "hold" ? `/${name}` : "/postgres";
const db = new Client({ connectionString: url.href });
await db.connect();
const locks = async () => (await db.query(`SELECT l.pid, l.granted, a.state, a.wait_event, left(a.query, 50) AS query
  FROM pg_locks l JOIN pg_stat_activity a USING (pid) JOIN pg_database d ON d.oid = l.database
  WHERE l.locktype = 'advisory' AND l.objid = 786195052 AND d.datname = $1`, [name])).rows;
if (command === "hold") {
  await db.query("SELECT pg_advisory_lock(786195052)");
  console.log("held by another session");
  await sleep(Number(seconds) * 1000);
} else {
  const start = Date.now();
  const wanted = command === "until-held";
  let rows = await locks();
  // For the kill: in the middle of the migrations, not at the first statement.
  while ((wanted ? !rows.some((r: { granted: boolean; state: string }) => r.granted && r.state === "active") : rows.length) && Date.now() - start < 60_000) {
    await sleep(wanted ? 5 : 20);
    rows = await locks();
  }
  if (wanted) await sleep(250);
  console.log(command, `${Date.now() - start} ms`, JSON.stringify(await locks()));
}
await db.end();
