import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const database = process.argv[2];
const statements = {
  yaarian_t052s3a_test: "DROP DATABASE IF EXISTS yaarian_t052s3a_test",
  yaarian_t052s3a_guard_test: "DROP DATABASE IF EXISTS yaarian_t052s3a_guard_test",
};
if (database !== "yaarian_t052s3a_test" && database !== "yaarian_t052s3a_guard_test") {
  throw new Error("Expected one of the assigned S3 test databases");
}
const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres");
if (url.hostname !== "127.0.0.1") throw new Error("S3 cleanup requires loopback PostgreSQL");
url.searchParams.delete("options");
url.pathname = "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await pool.query(statements[database]);
  const remains = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (remains.rowCount) throw new Error("S3 test database still exists");
  console.log(`Dropped ${database}`);
} finally {
  await pool.end();
}
