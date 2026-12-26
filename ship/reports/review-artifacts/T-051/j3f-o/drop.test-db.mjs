import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
const c = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await c.connect();
await c.query('DROP DATABASE IF EXISTS "yaarian_j3fo_test"');
await c.query('DROP DATABASE IF EXISTS "yaarian_j3fo_b_test"');
console.log((await c.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_j3fo%'")).rows);
await c.end();
