import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
const c = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres" }); // pragma: allowlist secret
await c.connect();
await c.query('DROP DATABASE IF EXISTS "yaarian_j3forch_test"');
console.log((await c.query("SELECT count(*) FROM pg_database WHERE datname IN ('yaarian_j3forch_test','yaarian_j3f_test')")).rows);
await c.end();
