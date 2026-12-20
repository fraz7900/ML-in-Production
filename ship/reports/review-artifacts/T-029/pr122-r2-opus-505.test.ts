// PR #122 round 2, Opus second review, F-T-029-505 (Astra). Run in services/backend/src, one worker, no file parallelism.
// Astra's pr122-r2-astra-505.test.ts plus a probe of the reused session's state. At fe9f73d: same backend PID reused
// (assertion fails), row rolled back, 503 internal, fired 0, and the reused session shows lock_timeout = 0 and
// statement_timeout = 0 (the SET LOCAL values were discarded with the rolled-back transaction), so it is clean.
// With budget.ts:81 changed to `if (sqlState(error) === undefined || isTimeout(error)) destroy();` it passes, and
// budget.test.ts, pr122-astra-501/502/503 stay green.
import { expect, it } from "vitest";
import { change } from "./delivery.js";
import { HttpError } from "./http.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("D-157: discard the connection after a marked COMMIT times out waiting for a row (+ session state)", async () => {
  const suite = await isolatedDatabase();
  const holder = await suite.pool.connect();
  try {
    await suite.pool.query(`
      CREATE TABLE held_probe (id int);
      INSERT INTO held_probe VALUES (1);
      CREATE TABLE end_probe (id int);
      CREATE FUNCTION delay_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM id FROM held_probe FOR UPDATE; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER slow_commit AFTER INSERT ON end_probe DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION delay_commit();
    `);
    await holder.query("BEGIN");
    await holder.query("SELECT * FROM held_probe FOR UPDATE");
    let inserted = false;
    let fired = 0;
    let before = -1;
    const result = await change(suite.pool, async (db, deliver) => {
      before = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      deliver.required(async () => { fired++; });
      await db.query("INSERT INTO end_probe VALUES (1)");
      inserted = true;
      throw new HttpError(409, "conflict", true);
    }, 300).then(() => "committed", (e: {status: number; code: string}) => [e.status, e.code]);
    const after = (await suite.pool.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const state = (await suite.pool.query(
      "SELECT current_setting('lock_timeout') AS lt, current_setting('statement_timeout') AS st")).rows[0];
    console.log({ before, after, fired, result, state });
    expect(before).toBeGreaterThan(0);
    expect(inserted).toBe(true);
    expect(result).toEqual([503, "internal"]);
    expect(fired).toBe(0);
    expect((await suite.pool.query("SELECT * FROM end_probe")).rowCount).toBe(0);
    expect(after).not.toBe(before);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
    await suite.close();
  }
}, 15000);
