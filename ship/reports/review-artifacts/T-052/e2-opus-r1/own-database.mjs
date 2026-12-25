// Drops the one database this review made (by full name) and counts the suite schemas of the shared test database.
import { createRequire } from "node:module";
const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/src/db.ts", import.meta.url))("pg");
const connect = async (database) => {
  const client = new Client({ host: "127.0.0.1", port: 5432, user: "yaarian", password: "yaarian_dev_only", database }); // pragma: allowlist secret
  await client.connect();
  return client;
};
const admin = await connect("postgres");
await admin.query("DROP DATABASE IF EXISTS e2opus_r1_neighbour_test");
console.log("databases:", (await admin.query("SELECT datname FROM pg_database ORDER BY 1")).rows.map((row) => row.datname).join(" "));
await admin.end();
const shared = await connect("yaarian_t009_test");
console.log("suite schemas:", (await shared.query("SELECT count(*)::int AS n FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows[0].n);
await shared.end();
