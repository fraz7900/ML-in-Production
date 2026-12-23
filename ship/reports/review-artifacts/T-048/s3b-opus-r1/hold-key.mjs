// Reviewer: stands for another suite that replaces accounts: holds (0, 0) of the test database 30 ms at a time, for 6 s.
import pg from "pg";

const url = new URL(process.env.DATABASE_URL ?? "postgres://yaarian:yaarian@127.0.0.1:5432/yaarian");
url.pathname = "/yaarian_t009_test";
const client = new pg.Client({ connectionString: url.href });
await client.connect();
const until = Date.now() + 6_000;
while (Date.now() < until) {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(0, 0)");
  await new Promise((r) => setTimeout(r, 30));
  await client.query("COMMIT");
  await new Promise((r) => setTimeout(r, 10));
}
await client.end();
console.log("held");
