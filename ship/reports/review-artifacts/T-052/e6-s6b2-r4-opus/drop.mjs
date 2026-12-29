// Drops my two databases by full name, port 5433 only.
import { createRequire } from "node:module";

const { Pool } = createRequire(process.cwd() + "/package.json")("pg");
const pool = new Pool({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres", max: 1 });
await pool.query("DROP DATABASE IF EXISTS yaarian_t052s6r4o_test");
await pool.query("DROP DATABASE IF EXISTS yaarian_t052s6r4o_guard_test");
console.log("left:", (await pool.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_t052s6r4o%'")).rows);
await pool.end();
