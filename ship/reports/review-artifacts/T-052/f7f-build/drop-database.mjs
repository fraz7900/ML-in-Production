import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url));
const { Pool } = require("pg");
const target = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (target.hostname !== "127.0.0.1") throw new Error("F7 database is not on loopback");
target.pathname = "/postgres";
const admin = new Pool({ connectionString: target.href, connectionTimeoutMillis: 2_500 });
try {
  await admin.query("DROP DATABASE IF EXISTS yaarian_f7_test");
  const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_f7_test'");
  if (result.rowCount !== 0) throw new Error("yaarian_f7_test still exists");
  console.log("Verified the F7 test database was dropped");
} finally {
  await admin.end();
}
