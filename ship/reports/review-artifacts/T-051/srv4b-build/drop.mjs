// Drops srv4b's own test databases, each by its full name, without FORCE.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await client.connect();
try {
  const names = ["yaarian_srv4_test", "yaarian_srv4_b_test", "yaarian_srv4_c_test"];
  for (const name of names) await client.query(`DROP DATABASE "${name}"`);
  const left = await client.query("SELECT count(*)::int AS n FROM pg_database WHERE datname = ANY($1)", [names]);
  console.log(`dropped ${names.join(", ")}; still there: ${left.rows[0].n}`);
} finally {
  await client.end();
}
