import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const database = process.argv[2];
if (database !== "yaarian_t052s4f_test" && database !== "yaarian_t052s4f_guard_test") {
  throw new Error("Expected one of the two assigned S4 test databases");
}
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("Expected loopback PostgreSQL");
url.pathname = "/postgres";
url.searchParams.delete("options");
const pool = new Pool({ connectionString: url.href });
try {
  await pool.query(`DROP DATABASE IF EXISTS "${database}"`);
  const { rowCount } = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (rowCount) throw new Error(`${database} still exists`);
  console.log(`Verified absent: ${database}`);
} finally {
  await pool.end();
}
