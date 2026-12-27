import { createRequire } from "node:module";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres");
if (databaseUrl.hostname !== "127.0.0.1") throw new Error("Expected loopback Postgres");
databaseUrl.pathname = "/postgres";
databaseUrl.search = "";
const names = new Set([
  "yaarian_j5a_a_test",
  "yaarian_j5b_a_test", "yaarian_j5b_b_test", "yaarian_j5b_c_test", "yaarian_j5b_d_test",
]);
const toDrop = process.argv.slice(2);
if (toDrop.length === 0 || toDrop.some((name) => !names.has(name))) throw new Error("Pass only the full J5a or J5b test database names");
const admin = new Client({ connectionString: databaseUrl.href, connectionTimeoutMillis: 2500 });
await admin.connect();
try {
  for (const name of toDrop) await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
} finally {
  await admin.end();
}
