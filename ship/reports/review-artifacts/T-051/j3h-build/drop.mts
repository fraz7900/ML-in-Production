import { createRequire } from "node:module";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("Expected local Postgres on 127.0.0.1");
url.pathname = "/postgres";
url.searchParams.delete("options");
const admin = new Client({ connectionString: url.href });
await admin.connect();
try {
  await admin.query('DROP DATABASE IF EXISTS "yaarian_j3h_test"');
  const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", ["yaarian_j3h_test"]);
  if (result.rowCount !== 0) throw new Error("yaarian_j3h_test still exists");
  console.log("yaarian_j3h_test is absent");
} finally {
  await admin.end();
}
