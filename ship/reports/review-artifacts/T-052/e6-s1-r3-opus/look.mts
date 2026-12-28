// What is left in the review's own database: every relation outside the system schemas, and every guard_* and suite_* schema.
// usage: tsx look.mts            list
//        tsx look.mts drop       drop the database by its full name
import { createRequire } from "node:module";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const NAME = "yaarian_t052s1r3o_test";
const url = new URL(readConfig().DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("only the local database");
url.searchParams.delete("options");
const drop = process.argv[2] === "drop";
url.pathname = drop ? "/postgres" : `/${NAME}`;
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try {
  if (drop) {
    await pool.query("DROP DATABASE yaarian_t052s1r3o_test");
    const { rowCount } = await pool.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052s1r3o_test'");
    console.log(rowCount === 0 ? "dropped yaarian_t052s1r3o_test" : "still there");
  } else {
    const schemas = await pool.query("SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_|^information_schema$|^public$' ORDER BY 1");
    const temp = await pool.query("SELECT count(*)::int AS n FROM pg_namespace WHERE nspname ~ '^pg_temp_'");
    const relations = await pool.query(`SELECT n.nspname || '.' || c.relname || ' (' || c.relkind::text || ')' AS name FROM pg_class c JOIN pg_namespace n
      ON n.oid = c.relnamespace WHERE n.nspname !~ '^pg_|^information_schema$|^guard_|^suite_' ORDER BY 1`);
    console.log("schemas:", schemas.rows.map((row: { nspname: string }) => row.nspname).join(" ") || "none");
    console.log("pg_temp schemas:", temp.rows[0].n);
    console.log("relations:", relations.rows.map((row: { name: string }) => row.name).join(" ") || "none");
  }
} finally {
  await pool.end();
}
