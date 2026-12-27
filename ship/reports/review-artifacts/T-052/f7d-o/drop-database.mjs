// Drops my own test database by its full name, on loopback only. It ends nobody's connection: with one open, it fails.
import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Pool } = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url))("pg");
const target = new URL(readConfig({ DEPLOY_ENV: "test" }).DATABASE_URL);
if (target.hostname !== "127.0.0.1") throw new Error("not on loopback");
target.pathname = "/postgres";
const admin = new Pool({ connectionString: target.href, connectionTimeoutMillis: 2_500 });
try {
  await admin.query("DROP DATABASE IF EXISTS yaarian_f7do_test");
  const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_f7do_test'");
  console.log(left.rowCount === 0 ? "yaarian_f7do_test is dropped" : "yaarian_f7do_test is still there");
} finally {
  await admin.end();
}
