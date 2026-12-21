// Reproduction for F-T-030-1641 (Opus round-2 review of PR #146 at 50fdd7c).
// Advisory locks are DATABASE-wide, but every suite schema numbers accounts.lock_seq from 1 (migrations/016_lock_seq.sql:
// GENERATED ALWAYS AS IDENTITY), so the pair key P(lo, hi) = pg_advisory_xact_lock(lo, hi) of one suite (db.ts:151, taken
// exclusive by db.ts:180) is the same lock as the pair key of another suite whose accounts have the same lock_seq numbers.
// The v3 GET takes P shared (openPairRequest -> keyedActiveFriendship -> lockPairKeys "shared", friends.ts:94) BEFORE it
// reaches the owner row. A foreign suite holding P exclusive therefore parks the GET on an advisory lock, never on the
// holder: pg_blocking_pids never contains the holder pid, the GET hits its 1 s lock cap (503), and the test fails after 10 s
// with "the GET was never observed waiting behind holder backend N". The same happened once in 40 unaided runs of the file
// on this host (data run 20 of loop 2, 00:46:29) while another agent's T-029 suite held P(29,30) exclusive for ~8 s in the
// same database.
//
// This script plays that other suite: it takes P(lo, hi) EXCLUSIVE for every 1 <= lo < hi <= MAX (the keys another suite's
// first MAX accounts would use) and holds them for holdSeconds. No schema, no table: the keys alone collide.
//
// Usage (Postgres up), from projects/yaarian/services/backend after building shared:
//   node <this file> "$PWD" [holdSeconds=25] [max=12] &
//   sleep 1; npx vitest run src/pr141-opus-1221-1223.test.ts -t '1221:'
// Expected at 50fdd7c: all three 1221 tests fail ("never observed waiting behind holder backend"). Without it: green.
import { createRequire } from "node:module";

const [backendDir, holdArg = "25", maxArg = "12"] = process.argv.slice(2);
if (!backendDir) {
  console.error("usage: node pr146-r2-opus-1641-pairkey.mjs <backend dir> [holdSeconds] [max]");
  process.exit(2);
}
const { Client } = createRequire(`${backendDir}/package.json`)("pg");
const url = process.env.DATABASE_URL ?? "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"; // pragma: allowlist secret
const max = Number(maxArg);
const client = new Client({ connectionString: url, application_name: "pr146_r2_opus_1641" });
await client.connect();
try {
  await client.query("BEGIN");
  for (let lo = 1; lo < max; lo++) for (let hi = lo + 1; hi <= max; hi++) await client.query("SELECT pg_advisory_xact_lock($1, $2)", [lo, hi]);
  console.log(`holding P(lo, hi) exclusive for 1 <= lo < hi <= ${max}, ${holdArg} s`);
  await new Promise(resolve => setTimeout(resolve, Number(holdArg) * 1000));
  await client.query("ROLLBACK");
  console.log("released");
} finally {
  await client.end();
}
