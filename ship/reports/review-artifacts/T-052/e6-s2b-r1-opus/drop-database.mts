import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const database = process.argv[2] ?? "";
const statements: Record<string, string> = {
  yaarian_t052s2bo_test: "DROP DATABASE yaarian_t052s2bo_test",
  yaarian_t052s2bo_guard_test: "DROP DATABASE yaarian_t052s2bo_guard_test",
};
const statement = statements[database];
if (!statement) throw new Error("Expected one of my two test databases");
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("Loopback Postgres only");
url.searchParams.delete("options");
url.pathname = "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await pool.query(statement);
  const left = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (left.rowCount !== 0) throw new Error("Still there");
  console.log(`Dropped ${database}`);
} finally { await pool.end(); }
