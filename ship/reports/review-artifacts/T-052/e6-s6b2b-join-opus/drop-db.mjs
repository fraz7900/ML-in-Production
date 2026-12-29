// Drops this review's two databases by full name, on port 5433 only.
import { createRequire } from "node:module";

const pg = createRequire(import.meta.url)("../../projects/yaarian/node_modules/pg");
const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
try {
  await client.query("DROP DATABASE IF EXISTS yaarian_t052jo_test");
  await client.query("DROP DATABASE IF EXISTS yaarian_t052jo_test_guard_test");
  await client.query("DROP DATABASE IF EXISTS yaarian_t052jo_guard_test");
  const left = await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t052jo%'");
  console.log("left:", left.rows);
} finally {
  await client.end();
}
