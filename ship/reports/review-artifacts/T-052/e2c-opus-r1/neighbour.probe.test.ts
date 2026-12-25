// Fresh Opus, round 1 of T-052 E2: another suite of the same database has a request that waits for ITS call row, as the
// races of calls/ do, while close-account.test.ts "waits for a held call ..." runs. Both files run at once, in a database
// of this review only (the plugin "e2-own-database" changes the name in test-db.ts).
import { expect, it } from "vitest";

import { isolatedDatabase } from "@src/test-db.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("a neighbour waits for a call row of its own", { timeout: 60_000 }, async () => {
  const suite = await isolatedDatabase();
  const [holder, waiter] = [await suite.pool.connect(), await suite.pool.connect()];
  try {
    await holder.query("BEGIN");
    await holder.query("LOCK TABLE calls IN ACCESS EXCLUSIVE MODE");
    await waiter.query("BEGIN");
    await waiter.query("SET LOCAL statement_timeout = 0");
    // Two that wait: the unscoped count of round 1 would then never be 1.
    const second = await suite.pool.connect();
    await second.query("BEGIN");
    await second.query("SET LOCAL statement_timeout = 0");
    const also = second.query({ text: "SELECT * FROM calls WHERE id = 'call_y' FOR UPDATE", query_timeout: 60_000 } as never);
    void (also as unknown as Promise<unknown>).then(() => second.release(true));
    const waiting = waiter.query({ text: "SELECT * FROM calls WHERE id = 'call_x' FOR UPDATE", query_timeout: 60_000 } as never);
    for (let second = 0; second < 20; second++) {
      await delay(1_000);
      const { rows } = await suite.pool.query(`SELECT pid, wait_event_type, application_name, left(query, 90) AS query
        FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
      process.stderr.write(`second ${second} ${JSON.stringify(rows)}\n`);
    }
    await holder.query("COMMIT");
    expect(((await waiting) as unknown as { rowCount: number }).rowCount).toBe(0);
    await waiter.query("COMMIT");
  } finally {
    holder.release(true);
    waiter.release(true);
    await suite.close();
  }
});
