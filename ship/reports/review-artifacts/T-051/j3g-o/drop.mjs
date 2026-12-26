import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
const url = (db) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${db}`; // pragma: allowlist secret
for (const db of ["yaarian_j3go_test", "yaarian_j3go_b_test"]) {
  const c = new pg.Client({ connectionString: url(db) });
  await c.connect();
  console.log(db, "schemas left:", (await c.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows.length,
    "other sessions:", (await c.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")).rows.length);
  await c.end();
}
const c = new pg.Client({ connectionString: url("postgres") });
await c.connect();
await c.query('DROP DATABASE IF EXISTS "yaarian_j3go_test"');
await c.query('DROP DATABASE IF EXISTS "yaarian_j3go_b_test"');
console.log("databases left:", (await c.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_j3go%'")).rows);
await c.end();
