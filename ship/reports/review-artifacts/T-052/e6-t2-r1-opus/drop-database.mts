// Drops this review's own test database, and no other. Same form as the builder's script.
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const OWN = "yaarian_t052t2o_test";
if (process.argv[2] !== OWN) throw new Error(`This script drops ${OWN} only`);

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig({ ...process.env, NODE_ENV: "test" }).DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("cleanup requires loopback Postgres");
url.searchParams.delete("options");
url.pathname = "/postgres";
const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await admin.query(`DROP DATABASE ${OWN}`);
  const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [OWN]);
  if (result.rowCount !== 0) throw new Error("the test database still exists");
  console.log(`Dropped ${OWN}`);
} finally {
  await admin.end();
}
