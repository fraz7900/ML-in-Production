// Drops this review's own test database, by its full name, without FORCE.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await client.connect();
try {
  await client.query('DROP DATABASE "yaarian_srv4bo_test"');
  const left = await client.query("SELECT count(*)::int AS n FROM pg_database WHERE datname = 'yaarian_srv4bo_test'");
  console.log(`dropped yaarian_srv4bo_test; still there: ${left.rows[0].n}`);
} finally {
  await client.end();
}
