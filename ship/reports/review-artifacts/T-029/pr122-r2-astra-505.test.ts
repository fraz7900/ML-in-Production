// Run in services/backend/src. A deferred trigger waits for a row lock inside COMMIT.
import { expect, it } from "vitest";
import { change } from "./delivery.js";
import { HttpError } from "./http.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("D-157: discard the connection after a marked COMMIT times out waiting for a row", async () => {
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
    console.log({before, after, fired, result});
    expect(before).toBeGreaterThan(0);
    expect(inserted).toBe(true);
    expect((await suite.pool.query("SELECT * FROM end_probe")).rowCount).toBe(0);
    // Compare disposal only. The separate status and dispatch fixes changed the other logged values.
    expect(after).not.toBe(before);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
    await suite.close();
  }
}, 15000);
