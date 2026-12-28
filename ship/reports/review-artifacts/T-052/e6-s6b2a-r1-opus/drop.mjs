// Drops one of the two databases of this review on the fast test server (5433), by its full name. Nothing else.
import { createRequire } from "node:module";
const pg = createRequire(import.meta.url)("../../projects/yaarian/node_modules/pg");
const target = process.argv[2];
if (!["yaarian_t052s6b2ao_test", "yaarian_t052s6b2ao_guard_test"].includes(target)) throw new Error("not one of mine");
const client = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" });
await client.connect();
const there = async () => (await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t052s6b2ao%'")).rows.map((r) => r.datname);
console.log("before", await there());
await client.query(`DROP DATABASE IF EXISTS ${target}`);
console.log("after", await there());
await client.end();
