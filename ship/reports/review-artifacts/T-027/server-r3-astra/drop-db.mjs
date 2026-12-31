import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const client = new pg.Client({
  connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian",
  connectionTimeoutMillis: 5000,
});
await client.connect();
try {
  await client.query("DROP DATABASE yaarian_unfriend_r3_a_test");
  const check = await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_unfriend_r3_a_test'");
  if (check.rowCount) throw new Error("Assigned database remains");
  console.log("Verified yaarian_unfriend_r3_a_test is absent");
} finally {
  await client.end();
}
