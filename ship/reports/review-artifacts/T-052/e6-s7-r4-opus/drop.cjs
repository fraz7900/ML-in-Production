// Drops only this reviewer's own test database and its guard, by full name, on port 5433.
const { Client } = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/node_modules/pg");
(async () => {
  const db = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian" });
  await db.connect();
  try {
    await db.query("DROP DATABASE IF EXISTS yaarian_t052s7r4o_test");
    await db.query("DROP DATABASE IF EXISTS yaarian_t052s7r4o_guard_test");
    const left = await db.query("SELECT datname FROM pg_database WHERE datname IN ('yaarian_t052s7r4o_test', 'yaarian_t052s7r4o_guard_test')");
    console.log("left:", left.rowCount);
  } finally { await db.end(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
