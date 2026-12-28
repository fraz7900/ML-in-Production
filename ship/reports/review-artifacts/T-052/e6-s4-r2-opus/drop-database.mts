// Drops one of the two test databases of this review (made by its own test runs), on the loopback Postgres only.
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const OWN = ["yaarian_t052s4o2_test", "yaarian_t052s4o2_guard_test"];
const name = process.argv[2] ?? "";
if (!OWN.includes(name)) throw new Error("not one of this review's databases");

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("only the loopback Postgres");
url.searchParams.delete("options");
url.pathname = "/postgres";
const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  const find = async () => (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount;
  const found = await find();
  if (found) await admin.query(`DROP DATABASE ${name}`);
  if (await find()) throw new Error(`${name} still exists`);
  console.log(found ? `Dropped ${name}` : `${name} did not exist`);
} finally {
  await admin.end();
}
