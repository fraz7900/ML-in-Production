// What the final question costs on a friendship with nothing left, in tables of a real size, and that it is inside the limit.
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { CONSENT_ERASE_BUDGET_MS, consentEraseWorkSql, eraseConsentStep } from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { everything, seedAccounts, seedPair } from "./seed.mts";

const PAIRS = 20_000;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => {
  suite = await isolatedDatabase();
  const { pool } = suite;
  await seedAccounts(pool);
  // In parts: the pool's own limit of 12 s for a statement is short for two row triggers on a busy machine.
  for (let from = 0; from < PAIRS; from += 2_500) await pool.query(`INSERT INTO friendships (id, account_a, account_b, since, removed_at, warmed_up_at)
    SELECT 'fshp_many_' || g, 'acct_a', 'acct_b', clock_timestamp() - interval '60 hours', clock_timestamp() - interval '49 hours',
      clock_timestamp() - interval '55 hours' FROM generate_series(${from + 1}, ${from + 2_500}) g`);
  await pool.query("INSERT INTO consents SELECT id, account_a FROM friendships");
  await pool.query("INSERT INTO consent_writers (friendship_id, account_id, writer) SELECT id, account_a, md5(id)::uuid FROM friendships");
  await pool.query(`INSERT INTO consent_ops (friendship_id, account_id, writer, op)
    SELECT friendship_id, account_id, writer, md5(friendship_id || g)::uuid FROM consent_writers, generate_series(1, 5) g`);
});
afterAll(async () => { await suite.close(); });

it("costs a few index reads on a clean pair", async () => {
  const id = "fshp_clean";
  await seedPair(suite.pool, id, "bare");
  expect((await eraseConsentStep(suite.pool, id, 1)).status).toBe("erased");
  const question = `SELECT 1 FROM friendships f WHERE f.id = '${id}' AND ${consentEraseWorkSql("f")}`;
  for (const analyzed of [false, true]) {
    if (analyzed) await suite.pool.query("ANALYZE friendships, consents, consent_owners, consent_writers, consent_ops, pair_notice");
    const plan = (await suite.pool.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${question}`)).rows.map((row) => row["QUERY PLAN"]);
    console.info(`analyzed: ${analyzed}\n${plan.join("\n")}`);
    if (analyzed) expect(plan.join("\n")).not.toContain("Seq Scan");
  }
  const took: number[] = [];
  for (let n = 0; n < 40; n++) {
    const started = performance.now();
    expect((await eraseConsentStep(suite.pool, id, 1)).status).toBe("nothing_left");
    took.push(performance.now() - started);
  }
  took.sort((a, b) => a - b);
  console.info(`step on a clean pair: median ${took[20]!.toFixed(1)} ms, longest ${took.at(-1)!.toFixed(1)} ms`);
});

it("stands inside the limit of the whole call: a slow question throws, and nothing is committed", async () => {
  const id = "fshp_slow";
  await seedPair(suite.pool, id, "bare");
  const before = await everything(suite.pool, id);
  const slow = { connect: async () => {
    const client = await suite.pool.connect();
    return Object.assign(Object.create(null) as PoolClient, {
      release: client.release.bind(client),
      query: async (text: string, values?: unknown[]) => client.query(text.includes("consent_erase_row")
        ? text.replace("WHERE f.id = $1", "WHERE pg_sleep(3) IS NOT NULL AND f.id = $1") : text, values),
    });
  } } as unknown as Pool;
  const started = performance.now();
  await expect(eraseConsentStep(slow, id, 1)).rejects.toThrow(/statement timeout|Query read timeout/);
  const took = performance.now() - started;
  console.info(`slow question ended after ${took.toFixed(0)} ms`);
  expect(took).toBeLessThan(CONSENT_ERASE_BUDGET_MS + 1_000);
  expect(await everything(suite.pool, id)).toBe(before);
  expect((await eraseConsentStep(suite.pool, id, 1)).status).toBe("erased");
});
