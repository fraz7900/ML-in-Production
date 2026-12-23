// Reviewer probe (F-T-048-163): stands for another suite that replaces accounts: holds (0, 0) 30 ms at a time, for 12 s.
import pg from "pg";
import { it } from "vitest";

import { readConfig } from "./config.js";

it("holds", async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.pathname = "/yaarian_t009_test";
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const until = Date.now() + 12_000;
  let held = 0;
  while (Date.now() < until) {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(0, 0)");
    await new Promise((r) => setTimeout(r, 30));
    await client.query("COMMIT");
    held++;
    await new Promise((r) => setTimeout(r, 10));
  }
  await client.end();
  console.log("held", held);
}, 30_000);
