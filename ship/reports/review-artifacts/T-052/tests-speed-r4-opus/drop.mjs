// Drops only this review's own two databases, by full name.
import { createRequire } from "node:module";
const { Client } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
if (process.env.NODE_ENV !== "test" || process.env.DEPLOY_ENV !== "test") throw Error("test only");
const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
try {
  const list = async () => (await client.query(
    "SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052sqo_test', 'yaarian_t052sqo_guard_test')")).rows;
  console.log("before", await list());
  await client.query("DROP DATABASE IF EXISTS yaarian_t052sqo_test");
  await client.query("DROP DATABASE IF EXISTS yaarian_t052sqo_guard_test");
  const after = await list();
  console.log("after", after);
  if (after.length) throw Error("still present");
} finally {
  await client.end();
}
