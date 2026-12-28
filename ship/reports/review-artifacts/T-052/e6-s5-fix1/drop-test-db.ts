import { createRequire } from "node:module";
import { resolve } from "node:path";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const name = process.argv[2];
if (name !== "yaarian_t052s5_test" && name !== "yaarian_t052s5_guard_test") throw new Error("Expected an S5 database name");
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("S5 databases are on 127.0.0.1");
url.searchParams.delete("options");
url.pathname = "/postgres";

const backendRequire = createRequire(resolve("projects/yaarian/services/backend/package.json"));
const { Pool } = backendRequire("pg");
const pool = new Pool({ connectionString: url.href });
async function drop() {
  try {
    await pool.query(`DROP DATABASE IF EXISTS ${name}`);
    process.stdout.write(`Ensured ${name} is absent\n`);
  } finally {
    await pool.end();
  }
}
void drop();
