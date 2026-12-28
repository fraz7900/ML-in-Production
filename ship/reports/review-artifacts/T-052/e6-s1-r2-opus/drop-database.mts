import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const url = new URL(readConfig().DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("only the local database");
url.searchParams.delete("options");
url.pathname = "/postgres";
const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  await admin.query("DROP DATABASE yaarian_t052s1r2o_test");
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052s1r2o_test'");
  console.log(rowCount === 0 ? "dropped yaarian_t052s1r2o_test" : "still there");
} finally {
  await admin.end();
}
