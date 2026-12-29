// Drops this review's two databases, by full name, on port 5433 only.
const { Client } = require("../../projects/yaarian/node_modules/pg");
(async () => {
  const client = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
  await client.connect();
  await client.query("DROP DATABASE IF EXISTS yaarian_t052s7o_test");
  await client.query("DROP DATABASE IF EXISTS yaarian_t052s7o_guard_test");
  const left = await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t052s7o%'");
  console.log("left:", left.rows.map((row) => row.datname));
  await client.end();
})().catch((error) => { console.error(error.message); process.exit(1); });
