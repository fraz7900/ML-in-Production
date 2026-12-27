// Drops my own test database by its full name and shows that it is gone.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";
const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw Error("not local");
url.pathname = "/postgres";
const pool = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 2500, max: 1 });
try {
  await pool.query("DROP DATABASE IF EXISTS yaarian_f6fo_test");
  console.log("yaarian_f6fo_test present:", (await pool.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_f6fo_test'")).rowCount);
} finally { await pool.end(); }
