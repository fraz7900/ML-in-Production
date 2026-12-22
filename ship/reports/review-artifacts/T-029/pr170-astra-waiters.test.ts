// Run beside consent-s5b-guards.test.ts. Reproduce two concurrent copies of
// unrelatedWaiters() in different schemas of the same Postgres test database.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { isolatedDatabase } from "./test-db.js";

it("the dummy gate of a second H-123 suite stays independent of the first", async () => {
  const source = readFileSync(new URL("./consent-s5b-guards.test.ts", import.meta.url), "utf8");
  const literal = /await gate!\.query\(lock, \[(\d+)\]\)/.exec(source);
  expect(literal, "adapt this reproduction if the key is now per suite").toBeTruthy();
  const key = literal![1];
  const a = await isolatedDatabase();
  const b = await isolatedDatabase();
  const first = await a.pool.connect();
  try {
    await first.query("BEGIN");
    await first.query("SELECT pg_advisory_xact_lock($1::bigint)", [key]);
    const second = await b.pool.query("SELECT pg_try_advisory_xact_lock($1::bigint) AS free", [key]);
    expect(second.rows[0].free).toBe(true);
  } finally {
    await first.query("ROLLBACK");
    first.release();
    await b.close();
    await a.close();
  }
}, 20000);
