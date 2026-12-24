// A killed run leaves its schema. Without a name: lists the schemas of database yaarian_t009_test that carry this trial's
// own migration (031_talk_asking.sql, which exists nowhere else), with their size and sessions. With a full name: drops
// that one, after the same look, and gives its block of lock numbers back.
// Usage: node trial/leftover.mjs [suite_...]
import pg from "pg";

const NAME = /^suite_[a-z0-9_]+$/;
const db = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test" }); // pragma: allowlist secret
await db.connect();
try {
  const { rows } = await db.query("SELECT nspname AS name FROM pg_namespace WHERE nspname LIKE 'suite\\_%' ORDER BY 1");
  const mine = [];
  const wantedOnly = process.argv[2];
  for (const { name } of rows.filter((row) => NAME.test(row.name) && (!wantedOnly || row.name === wantedOnly))) {
    // Other suites come and go meanwhile: a schema that has vanished is not ours.
    const own = await db.query(`SELECT 1 FROM ${name}.schema_migrations WHERE filename = '031_talk_asking.sql'`)
      .catch((error) => { if (error.code === "42P01") return { rowCount: 0 }; throw error; });
    if (!own.rowCount) continue;
    const { rows: [facts] } = await db.query(`SELECT (SELECT count(*)::int FROM ${name}.accounts) AS accounts,
      (SELECT count(*)::int FROM pg_stat_activity WHERE application_name = $1) AS sessions`, [name.slice(0, 63)]);
    mine.push({ name, ...facts });
  }
  console.log(rows.length, "suite schemas in all; of this trial:", mine);
  const wanted = process.argv[2];
  if (wanted) {
    const found = mine.find(({ name }) => name === wanted);
    if (!found || found.sessions > 0) throw new Error("not a schema of this trial, or in use");
    await db.query(`DROP SCHEMA ${wanted} CASCADE`);
    await db.query("DELETE FROM public.suite_lock_block WHERE schema_name = $1", [wanted]);
    console.log("dropped", wanted);
  }
} finally {
  await db.end();
}
