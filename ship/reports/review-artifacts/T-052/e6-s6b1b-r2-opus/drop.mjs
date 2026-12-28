// Drops the two databases of this review on the test server (5433), by full name. Nothing else.
import { createRequire } from "node:module";
const pg = createRequire(import.meta.url)("../../projects/yaarian/node_modules/pg");
const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
const mine = ["yaarian_t052bb2o_test", "yaarian_t052bb2o_guard_test"];
const there = async () => (await client.query("SELECT datname FROM pg_database WHERE datname = ANY($1)", [mine])).rows.map((r) => r.datname);
console.log("before", await there());
await client.query("DROP DATABASE IF EXISTS yaarian_t052bb2o_test");
await client.query("DROP DATABASE IF EXISTS yaarian_t052bb2o_guard_test");
console.log("after", await there());
await client.end();
