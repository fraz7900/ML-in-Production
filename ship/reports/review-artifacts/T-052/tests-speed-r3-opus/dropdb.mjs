// Lists my two test databases and, with "drop", removes exactly them by full name.
import { createRequire } from "node:module";
const require = createRequire("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/package.json");
const { Client } = require("pg");
const db = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await db.connect();
const list = async () => (await db.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052spr3_test', 'yaarian_t052spr3_guard_test', 'yaarian_t052spr3_test_guard_test')")).rows.map((r) => r.datname);
console.log("before", await list());
if (process.argv[2] === "drop") {
  await db.query("DROP DATABASE IF EXISTS yaarian_t052spr3_test");
  await db.query("DROP DATABASE IF EXISTS yaarian_t052spr3_guard_test");
  await db.query("DROP DATABASE IF EXISTS yaarian_t052spr3_test_guard_test");
  console.log("after", await list());
}
await db.end();
