// Lists the schemas that runs left in my own database, then drops that database by its full name.
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";

const url = (name) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${name}`;
const own = new pg.Client({ connectionString: url("yaarian_srv5o_test") });
await own.connect();
const left = await own.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'");
const sessions = await own.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = 'yaarian_srv5o_test' AND pid <> pg_backend_pid()");
console.log(`schemas left: ${left.rows.map((row) => row.nspname).join(", ") || "none"}; other sessions: ${sessions.rows[0].n}`);
await own.end();
if (process.argv[2] === "drop") {
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query("DROP DATABASE yaarian_srv5o_test");
  const rows = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_srv5o_test'");
  console.log(`dropped; databases left with that name: ${rows.rowCount}`);
  await admin.end();
}
