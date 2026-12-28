import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const database = process.argv[2];
const statements = {
  yaarian_t052s2b_test: "DROP DATABASE yaarian_t052s2b_test",
  yaarian_t052s2b_guard_test: "DROP DATABASE yaarian_t052s2b_guard_test",
};
if (database !== "yaarian_t052s2b_test" && database !== "yaarian_t052s2b_guard_test") {
  throw new Error("Expected one assigned S2b test database");
}
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("S2b cleanup requires loopback Postgres");
url.searchParams.delete("options");
url.pathname = "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await pool.query(statements[database]);
  const result = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (result.rowCount !== 0) throw new Error("S2b test database still exists");
  console.log(`Dropped ${database}`);
} finally { await pool.end(); }
