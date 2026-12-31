import { createRequire } from "node:module";
const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const client = new Client({
  host: "127.0.0.1",
  port: 5433,
  user: "yaarian",
  password: "yaarian_dev_only",
  database: "yaarian",
  connectionTimeoutMillis: 5000,
});
await client.connect();
try {
  await client.query("DROP DATABASE yaarian_small2_a_test");
  const check = await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_small2_a_test'");
  if (check.rowCount !== 0) throw new Error("database still present");
  console.log("yaarian_small2_a_test dropped and verified absent");
} finally {
  await client.end();
}
