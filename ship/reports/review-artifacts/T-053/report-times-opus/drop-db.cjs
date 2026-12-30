// Drops only this review's own database.
const { Client } = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/pg");

(async () => {
  const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
  await client.connect();
  await client.query("DROP DATABASE IF EXISTS yaarian_t053rto_test");
  const left = await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t053rto_test'");
  console.log("left:", left.rowCount);
  await client.end();
})().catch((error) => { console.error(error.message); process.exit(1); });
