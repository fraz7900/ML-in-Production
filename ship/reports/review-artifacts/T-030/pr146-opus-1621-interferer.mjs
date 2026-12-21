// Reproduction for F-T-030-1621 (Opus review of PR #146 at d36300f).
// Every backend test file shares the database yaarian_t009_test (test-db.ts: one schema per suite), and `npm run test:m1`
// runs files in parallel. The PR's `ownerLockWaiters()` counts every backend of that DATABASE (not of the suite's schema,
// not blocked by the test's own holder) that waits on a lock with a query text like '%FROM consent_owners%FOR UPDATE%'.
// consent-v3-routes.test.ts parks v3 requests on owner rows for 1.8-2.5 s, with exactly that text. This script plays that
// other file: in its OWN schema it holds a row and parks one waiter whose text is exactly loadOrderedConsent's.
//
// Modes:
//   now   park at once. The 1221 test then sees count=1 before its own GET is parked, releases early, and the GET never
//         waits: the test passes WITHOUT exercising the property (it also passes with the 1221 fix reverted).
//   after wait until some other backend is parked on an owner row (the 1221 GET), then park. The 1221 test sees 2, never
//         1, until its GET hits the 1 s lock cap; then 1 (this waiter), it releases, and the GET has answered 503: red.
//
// Usage (Postgres up):
//   DATABASE_URL=postgresql://USER:PASS@127.0.0.1:5432/yaarian_t009_test \
//     node pr146-opus-1621-interferer.mjs <path to projects/yaarian/services/backend> <now|after> [holdSeconds=25] &
//   # then, from services/backend:
//   npx vitest run src/pr141-opus-1221-1223.test.ts -t 1221
// Without this script the same command is green.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const [backendDir, mode, holdArg = "25"] = process.argv.slice(2);
if (!backendDir || !["now", "after"].includes(mode) || !process.env.DATABASE_URL) {
  console.error("usage: DATABASE_URL=... node pr146-opus-1621-interferer.mjs <backend dir> <now|after> [holdSeconds]");
  process.exit(2);
}
const holdMs = Number(holdArg) * 1000;
const { Client } = createRequire(`${backendDir}/package.json`)("pg");
const schema = `pr146_opus_1621_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const connect = async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query(`SET search_path = ${schema}`);
  return client;
};

const setup = await connect();
await setup.query(`CREATE SCHEMA ${schema}`);
await setup.query(`CREATE TABLE ${schema}.consent_owners (friendship_id text, account_id text, own_version bigint)`);
await setup.query(`INSERT INTO ${schema}.consent_owners VALUES ('f', 'a', 0)`);

const holder = await connect();
const waiter = await connect();
try {
  await holder.query("BEGIN");
  await holder.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", ["f", "a"]);
  if (mode === "after") {
    console.log("watching for a parked owner-row waiter");
    for (;;) {
      const { rows } = await setup.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()
        AND wait_event_type = 'Lock' AND query LIKE '%FROM consent_owners%FOR UPDATE%' AND pid <> pg_backend_pid()`);
      if (rows[0].n > 0) break; // no sleep: it must park inside the test's 5 ms poll interval (a race, see the finding)
    }
  }
  await waiter.query(`SET lock_timeout = ${holdMs + 5000}`);
  const parked = waiter.query(`
    SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE
  `, ["f", "a"]);
  console.log(`parked (mode ${mode}, schema ${schema}, ${holdMs} ms)`);
  await sleep(holdMs);
  await holder.query("ROLLBACK");
  await parked;
  console.log("released");
} finally {
  await setup.query(`DROP SCHEMA ${schema} CASCADE`);
  await Promise.all([setup.end(), holder.end(), waiter.end()]);
}
