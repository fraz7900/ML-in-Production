// Drops the two test databases of this pass by their full names, on the throwaway server (port 5433).
const { Client } = require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/node_modules/pg");

async function main() {
  const db = new Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian" });
  await db.connect();
  try {
    await db.query("DROP DATABASE IF EXISTS yaarian_t052s7_test");
    await db.query("DROP DATABASE IF EXISTS yaarian_t052s7_guard_test");
    const left = await db.query("SELECT datname FROM pg_database WHERE datname LIKE 'yaarian_t052s7%'");
    process.stdout.write(`left: ${left.rows.length}\n`);
  } finally {
    await db.end();
  }
}
main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
