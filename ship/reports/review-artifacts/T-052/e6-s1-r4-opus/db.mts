// T-052 S1 round 4 (Opus). Usage: tsx db.mts list | holds <name> | waits | drop <name> | clean-ordinary <name>
// Only names of mine: ^yaarian_t052s1r4o[a-z0-9_]*_test$
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const [command, name] = process.argv.slice(2);
if (name !== undefined && !/^yaarian_t052s1r4o[a-z0-9_]*_test$/.test(name)) throw new Error("not my database");
const url = new URL(readConfig({ ...process.env, DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("loopback only");
url.pathname = command === "holds" ? `/${name}` : "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 });
const show = async (sql: string, args: unknown[] = []) => console.table((await pool.query(sql, args)).rows);
try {
  if (command === "list") {
    await show("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_t052s1r4o%' ORDER BY 1");
    await show("SELECT version(), current_setting('max_connections') AS max, (SELECT count(*) FROM pg_stat_activity) AS now");
  } else if (command === "holds") {
    await show(`SELECT 'schema ' || nspname AS object FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema')
      UNION ALL SELECT 'relation ' || c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
      UNION ALL SELECT 'function ' || p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace ORDER BY 1 LIMIT 40`);
  } else if (command === "waits") {
    await show(`SELECT pid, datname, state, wait_event_type, wait_event, round(extract(epoch FROM now() - query_start)::numeric, 1) AS s,
      left(query, 60) AS query FROM pg_stat_activity WHERE datname LIKE 'yaarian\\_t052s1r4o%' OR query LIKE '%yaarian\\_t052s1r4o%' ORDER BY s DESC`);
  } else if (command === "drop" && name) {
    const start = Date.now();
    await pool.query(`DROP DATABASE IF EXISTS ${name}`);
    const left = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    console.log(name, left.rowCount ? "STILL THERE" : "dropped", `${Date.now() - start} ms`);
  } else throw new Error("usage");
} finally { await pool.end(); }
