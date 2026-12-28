import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("S3 test status requires loopback PostgreSQL");
url.searchParams.delete("options");
url.pathname = "/postgres";
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  const result = await pool.query(`SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS present,
    (SELECT wait_event_type FROM pg_stat_activity WHERE query = 'DROP DATABASE IF EXISTS ' || $1) AS wait_type,
    (SELECT wait_event FROM pg_stat_activity WHERE query = 'DROP DATABASE IF EXISTS ' || $1) AS wait_event`,
  ["yaarian_t052s3_guard_test"]);
  console.log(result.rows[0]);
} finally {
  await pool.end();
}
