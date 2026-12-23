// T-029 S1: H-146 (docs/lock-coupling-design.md, section 3 "Budgets" and F-T-029-146). A transaction class has a lock
// budget. Before each statement the helper sets lock_timeout AND statement_timeout to the time that remains, so one
// statement that waits twice (each wait shorter than the remainder, the sum longer) still aborts at the remainder.
// The note's "remaining + 2 s of statement slack" is not used: both reviewers showed it overruns the budget (Astra and
// Opus F-T-029-146), and H-146 itself says "it aborts at the remaining time".
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { transactWithin } from "./budget.js";
import { HttpError } from "./http.js";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const FIRST_RELEASE_MS = 1_500;
const SECOND_RELEASE_MS = 3_000;
const REMAINING_MS = 2_000;

describe.skipIf(skipDbTests)("T-029 S1 budget helper (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  // One statement over two rows, each held by its own connection and released at a different time.
  async function twoWaits(budgetMs: number) {
    const [a, b] = await s.users(2);
    const [first, second] = [s.role("first"), s.role("second")];
    const rowLock = (id: string): Array<[string, unknown[]]> => [["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [id]]];
    const [heldFirst, heldSecond] = [await s.hold(first, rowLock(a!.accountId)), await s.hold(second, rowLock(b!.accountId))];
    const timers = [setTimeout(() => void heldFirst.release(), FIRST_RELEASE_MS), setTimeout(() => void heldSecond.release(), SECOND_RELEASE_MS)];
    const started = Date.now();
    try {
      const outcome = await transactWithin(suite.pool, budgetMs, (db) =>
        db.query("SELECT id FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE", [[a!.accountId, b!.accountId]]))
        .then(() => "completed", (error: unknown) => error instanceof HttpError ? `${error.status}:${error.code}` : String(error));
      return { outcome, elapsedMs: Date.now() - started };
    } finally {
      timers.forEach(clearTimeout);
    }
  }

  it("[H-146] a statement that waits twice aborts at the remaining budget, with the class's 503", async () => {
    const { outcome, elapsedMs } = await twoWaits(REMAINING_MS);
    expect(outcome).toBe("503:internal");
    expect(elapsedMs).toBeGreaterThanOrEqual(REMAINING_MS - 50);
    expect(elapsedMs).toBeLessThan(REMAINING_MS + 400);
  });

  // A slack above the budget is judged on the limits the server sets: an elapsed time cannot tell 250 ms from a slow computer.
  it("[H-146] the statement gets no more time than the lock, and neither more than the budget", async () => {
    const budgetMs = 10_000;
    const limits = await transactWithin(suite.pool, budgetMs, async (db) => (await db.query<{ ms: number }>(
      "SELECT setting::int AS ms FROM pg_settings WHERE name IN ('lock_timeout', 'statement_timeout') ORDER BY name")).rows);
    const [lock, statement] = limits.map((limit) => limit.ms);
    expect(lock).toBeGreaterThan(0);
    expect(lock).toBeLessThanOrEqual(budgetMs);
    expect(statement).toBe(lock);
  });

  it("[H-146 control] the same two waits finish when the budget covers both", async () => {
    const { outcome, elapsedMs } = await twoWaits(6_000);
    expect(outcome).toBe("completed");
    expect(elapsedMs).toBeGreaterThanOrEqual(SECOND_RELEASE_MS - 50);
  });

  it("[H-146] at zero remaining the helper issues no further statement", async () => {
    let issued = 0;
    const outcome = await transactWithin(suite.pool, 40, async (db) => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      issued += 1;
      await db.query("SELECT 1");
      issued += 1;
    }).then(() => "completed", (error: unknown) => error instanceof HttpError ? error.status : String(error));
    expect(outcome).toBe(503);
    expect(issued).toBe(1);
  });

  // F-T-029-502 (second half): an error marked to commit makes change() emit its events. If that COMMIT fails, the
  // transaction rolled back, so the caller must get the failure (503) and not the original error that carries events.
  it("[F-T-029-502] a failed COMMIT of an error marked to commit surfaces as 503, never as the marked error", async () => {
    await suite.pool.query(`
      CREATE TABLE IF NOT EXISTS marked_held (id int);
      INSERT INTO marked_held VALUES (1);
      CREATE TABLE IF NOT EXISTS marked_end (id int);
      CREATE OR REPLACE FUNCTION marked_wait() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM id FROM marked_held FOR UPDATE; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER marked_slow AFTER INSERT ON marked_end DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION marked_wait();
    `);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT * FROM marked_held FOR UPDATE");
      const outcome = await transactWithin(suite.pool, REMAINING_MS, async (db) => {
        await db.query("INSERT INTO marked_end VALUES (1)");
        throw new HttpError(409, "conflict", true);
      }).then(() => "completed", (error: unknown) => error instanceof HttpError ? `${error.status}:${error.code}` : String(error));
      expect(outcome).toBe("503:internal");
      expect((await suite.pool.query("SELECT 1 FROM marked_end")).rowCount).toBe(0);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });
});
