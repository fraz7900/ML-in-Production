// Run in services/backend/src. A deferred trigger waits for a row lock inside COMMIT.
import { expect, it } from "vitest";
import { transactWithin } from "./budget.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("H-146: timeout during COMMIT maps to 503 internal", async () => {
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
    const result = await transactWithin(suite.pool, 300, async db => {
      await db.query("INSERT INTO end_probe VALUES (1)");
      inserted = true;
    }).then(() => "committed", (e: {status: number; code: string}) => [e.status, e.code]);
    expect(inserted).toBe(true);
    expect((await suite.pool.query("SELECT * FROM end_probe")).rowCount).toBe(0);
    expect(result).toEqual([503, "internal"]);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
    await suite.close();
  }
}, 15000);
