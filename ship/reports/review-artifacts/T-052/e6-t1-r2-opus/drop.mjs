// Drops this review's own test database, named in full, on 127.0.0.1.
import { createRequire } from "node:module";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const url = new URL(process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres");
if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") throw Error("not local");
url.pathname = "/postgres";
const client = new Client({ connectionString: url.href });
await client.connect();
const there = async () => (await client.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052t1r2o_test'")).rowCount;
console.log("before:", await there(), "sessions:", (await client.query("SELECT 1 FROM pg_stat_activity WHERE datname = 'yaarian_t052t1r2o_test'")).rowCount);
await client.query("DROP DATABASE IF EXISTS yaarian_t052t1r2o_test");
console.log("after:", await there());
await client.end();
