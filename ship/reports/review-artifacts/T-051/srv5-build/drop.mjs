// Drops srv5's own test database by its full name.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" });
await client.connect();
try {
  await client.query("DROP DATABASE yaarian_srv5_test");
  const left = await client.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_srv5_test'");
  console.log(`dropped; rows left with that name: ${left.rowCount}`);
} finally {
  await client.end();
}
