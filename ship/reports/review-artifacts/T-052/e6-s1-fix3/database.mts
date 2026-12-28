// T-052 S1 fix3: drops one of this task's two databases by its full name, or shows what the guard's database holds.
// Usage: tsx database.mts drop <name> | holds
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const guard = "yaarian_t052s1f3_guard_test";
const mine = ["yaarian_t052s1f3_test", guard];
const [command, name] = process.argv.slice(2);
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("This script requires loopback Postgres");
url.searchParams.delete("options");
url.pathname = command === "holds" ? `/${guard}` : "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
const query = `SELECT 'schema ' || nspname AS object FROM pg_namespace
    WHERE nspname NOT IN ('public', 'information_schema') AND nspname !~ '^pg_'
  UNION ALL
  SELECT 'relation ' || n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_toast'
  ORDER BY object`;
try {
  if (command === "holds") {
    const { rows } = await pool.query(query);
    console.log(query);
    console.log(`${guard}: ${rows.length} objects`, rows.slice(0, 10));
  } else if (command === "list") {
    const { rows } = await pool.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_t052s1f3%' ORDER BY datname");
    console.log(`databases of this task: ${rows.length}`, rows);
  } else if (command === "drop" && mine.includes(name)) {
    await pool.query(`DROP DATABASE IF EXISTS ${name}`);
    const left = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (left.rowCount !== 0) throw new Error(`${name} still exists`);
    console.log(`Dropped ${name}`);
  } else {
    throw new Error("Usage: drop <one of this task's databases> | holds");
  }
} finally {
  await pool.end();
}
