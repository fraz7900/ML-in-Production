// drop.cjs [--yes]: lists this review's two databases on port 5433 and drops exactly these, by full name.
const { createRequire } = require("node:module");
const { Client } = createRequire(process.cwd() + "/package.json")("pg");
const NAMES = ["yaarian_t052s7r3o_test", "yaarian_t052s7r3o_guard_test"];
const db = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" }); // pragma: allowlist secret
const list = async () => (await db.query(`SELECT d.datname, (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datname = d.datname) AS users
  FROM pg_database d WHERE d.datname LIKE 'yaarian_t052s7r3o%' ORDER BY 1`)).rows;
(async () => {
  await db.connect();
  try {
    console.log("before", await list());
    if (!process.argv.includes("--yes")) return;
    for (const name of NAMES) await db.query(`DROP DATABASE IF EXISTS ${name}`);
    console.log("after", await list());
  } finally { await db.end(); }
})();
