// Scratch: make my own test database on 5433 and print its tables and columns after all migrations.
const { createRequire } = require("node:module");
const { readFileSync, readdirSync } = require("node:fs");
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian";
const { Client } = createRequire(`${root}/package.json`)("pg");
const base = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433";
const name = "yaarian_t052s7_test";

async function main() {
  const admin = new Client({ connectionString: `${base}/yaarian` });
  await admin.connect();
  const found = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!found.rowCount) await admin.query(`CREATE DATABASE ${name}`);
  const role = await admin.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  console.log("superuser", role.rows[0].rolsuper, "made", !found.rowCount);
  await admin.end();

  const db = new Client({ connectionString: `${base}/${name}` });
  await db.connect();
  await db.query("BEGIN");
  await db.query("CREATE SCHEMA s7_look");
  await db.query("SET LOCAL search_path = s7_look");
  const dir = `${root}/services/backend/migrations`;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.query(readFileSync(`${dir}/${file}`, "utf8"));
  }
  const rows = await db.query(`SELECT table_name, string_agg(column_name ||
      CASE WHEN data_type LIKE 'timestamp%' THEN '@' ELSE '' END, ' ' ORDER BY ordinal_position) AS columns
    FROM information_schema.columns WHERE table_schema = 's7_look' GROUP BY table_name ORDER BY table_name`);
  for (const row of rows.rows) console.log(`${row.table_name}: ${row.columns}`);
  const keys = await db.query(`SELECT c.relname AS t, string_agg(a.attname, ',' ORDER BY a.attnum) AS k
    FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
    WHERE i.indisprimary AND n.nspname = 's7_look' GROUP BY c.relname ORDER BY 1`);
  console.log("KEYS", keys.rows.map((r) => `${r.t}(${r.k})`).join(" "));
  await db.query("ROLLBACK");
  await db.end();
}
main().catch((error) => { console.error(error.message); process.exit(1); });
