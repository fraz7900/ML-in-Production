import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const OWN = ["yaarian_t052s4_test", "yaarian_t052s4_guard_test"];
const name = process.argv[2] ?? "";
if (!OWN.includes(name)) throw new Error("not one of this slice's databases");

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("S4 cleanup requires loopback Postgres");
url.searchParams.delete("options");
url.pathname = "/postgres";
const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  const found = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (found.rowCount) await admin.query(`DROP DATABASE ${name}`);
  const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (left.rowCount) throw new Error(`${name} still exists`);
  console.log(found.rowCount ? `Dropped ${name}` : `${name} did not exist`);
} finally {
  await admin.end();
}
