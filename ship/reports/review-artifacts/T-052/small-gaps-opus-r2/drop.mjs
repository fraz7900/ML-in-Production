// Drops the round 2 Opus reviewer's own test database and nothing else.
import pg from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/node_modules/pg/lib/index.js";
const admin = new pg.Client({ connectionString: "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres" }); // pragma: allowlist secret
await admin.connect();
await admin.query("DROP DATABASE IF EXISTS yaarian_t052sgo2_test");
const left = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t052sgo2_test'");
console.log("yaarian_t052sgo2_test left:", left.rowCount);
await admin.end();
