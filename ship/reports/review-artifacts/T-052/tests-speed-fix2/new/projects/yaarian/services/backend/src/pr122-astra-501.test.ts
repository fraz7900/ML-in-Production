// Run in services/backend/src. Only the SET response is delayed. SQL and commit are real.
import { expect, it } from "vitest";
import type { Pool } from "pg";
import { setTimeout as delay } from "node:timers/promises";
import { transactWithin } from "./budget.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("H-146: configuration latency cannot buy extra execution time or a late commit", async () => {
  const suite = await isolatedDatabase();
  try {
    await suite.pool.query("CREATE TABLE budget_probe (id int)");
    for (const [ack, work] of [[0, 30], [180, 190], [380, 0]] as const) {
      const budget = 300;
      const start = Date.now();
      let issued: number | null = null;
      const pool = { connect: async () => {
        const client = await suite.pool.connect();
        return {
          release: (bad?: boolean) => client.release(bad),
          query: async (sql: string, values?: unknown[]) => {
            if (sql.includes("INSERT INTO budget_probe")) issued = Date.now() - start;
            const result = await client.query(sql, values);
            if (sql.includes("set_config")) await delay(ack);
            return result;
          },
        };
      } } as unknown as Pool;
      const result = await transactWithin(pool, budget, db =>
        db.query("INSERT INTO budget_probe SELECT $1 FROM pg_sleep($2)", [ack, work / 1000]))
        .then(() => "committed", (e: {status: number; code: string}) => [e.status, e.code]);
      const elapsed = Date.now() - start;
      const stored = (await suite.pool.query("SELECT * FROM budget_probe WHERE id=$1", [ack])).rowCount;
      console.log({ ack, work, issued, elapsed, result, stored });
      expect.soft(result).toEqual(ack ? [503, "internal"] : "committed");
      expect.soft(stored).toBe(ack ? 0 : 1);
      if (ack > budget) expect.soft(issued).toBeNull();
    }
  } finally { await suite.close(); }
}, 15000);
