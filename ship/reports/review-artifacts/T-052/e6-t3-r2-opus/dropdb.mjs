// node dropdb.mjs yaarian_t052t3r2o_test   drops this review's own local test database and nothing else
import { createRequire } from "node:module";

const OWN = "yaarian_t052t3r2o_test";
if (process.argv[2] !== OWN) throw new Error("only this review's own database");
const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const admin = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await admin.connect();
try {
  await admin.query("DROP DATABASE IF EXISTS yaarian_t052t3r2o_test");
  const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052t3r2o_test'");
  console.log(`left: ${left.rowCount}`);
} finally { await admin.end(); }
