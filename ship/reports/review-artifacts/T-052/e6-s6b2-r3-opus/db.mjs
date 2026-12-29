// make | drop: my two databases by full name, port 5433 only.
import { createRequire } from "node:module";

const { Pool } = createRequire(process.cwd() + "/package.json")("pg");
const pool = new Pool({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres", max: 1 });
if (process.argv[2] === "make") await pool.query("CREATE DATABASE yaarian_t052s6r3o_test");
if (process.argv[2] === "drop") {
  await pool.query("DROP DATABASE IF EXISTS yaarian_t052s6r3o_test");
  await pool.query("DROP DATABASE IF EXISTS yaarian_t052s6r3o_guard_test");
}
console.log((await pool.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian\\_t052s6r3o%'")).rows);
await pool.end();
