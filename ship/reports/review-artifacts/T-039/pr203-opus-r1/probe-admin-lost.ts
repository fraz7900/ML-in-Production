// What happens when Postgres closes the admin connection that withBackend holds for the whole run?
// Ends only the one session that this script's own withBackend opened (found by its own database name).
import { Client } from "pg";

import { isolatedStorage, withBackend } from "../../scripts/e2e-backend.js";
import { dropIsolatedDatabase, readProcessStartTime } from "../../scripts/phone-test-cleanup.js";

const url = new URL(isolatedStorage(`yaarian_e2e_${"0".repeat(24)}`).DATABASE_URL);
url.pathname = "/postgres";
const watcher = new Client({ connectionString: url.href });
await watcher.connect();

let db = "";
let pid = 0;
let uncaught = "none";
// Without this listener Node would end the process here, without any clean-up.
process.on("uncaughtException", (error) => { uncaught = error.message; });
const outcome = await withBackend(async () => {
  const res = await watcher.query(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query = $1 AND pid <> pg_backend_pid()",
    [`CREATE DATABASE "${db}"`]);
  console.log("own admin sessions ended:", res.rowCount);
  await new Promise((resolve) => setTimeout(resolve, 500));
}, { onDatabasePlanned: (name) => { db = name; }, onProcessStarted: (p) => { pid = p; } })
  .then(() => "resolved", (error: Error) => `rejected: ${error.message}`);
const left = await watcher.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
console.log({ uncaught, outcome, childGone: readProcessStartTime(pid) === null, databaseLeft: left.rowCount === 1 });
if (left.rowCount === 1) await dropIsolatedDatabase(db);
const after = await watcher.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
console.log("left after my own drop:", after.rowCount);
await watcher.end();
