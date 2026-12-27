import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

const url = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("Expected loopback Postgres");
url.pathname = "/postgres";
const admin = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await admin.query("DROP DATABASE IF EXISTS yaarian_k3s_test");
  const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_k3s_test'");
  if (result.rowCount !== 0) throw new Error("yaarian_k3s_test still exists");
  console.log("Dedicated test database dropped and verified absent.");
} finally {
  await admin.end();
}
