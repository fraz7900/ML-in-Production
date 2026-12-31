// Drops the one database of this review, by its full name, and says which databases with that name are left.
import pg from "../../projects/yaarian/node_modules/pg/esm/index.mjs";

const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
try {
  await client.query("DROP DATABASE IF EXISTS yaarian_unfriend_rev_o_test");
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_unfriend_rev_o_test'");
  process.stdout.write(`left: ${rowCount}\n`);
} finally {
  await client.end();
}
