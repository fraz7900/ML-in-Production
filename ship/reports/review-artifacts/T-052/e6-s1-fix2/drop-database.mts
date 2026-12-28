import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("S1 follow-up cleanup requires loopback Postgres");
url.searchParams.delete("options");
url.pathname = "/postgres";
const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await admin.query("DROP DATABASE yaarian_t052s1f2_test");
  const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", ["yaarian_t052s1f2_test"]);
  if (result.rowCount !== 0) throw new Error("S1 follow-up test database still exists");
  console.log("Dropped yaarian_t052s1f2_test");
} finally {
  await admin.end();
}
