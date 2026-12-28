import { Pool } from "pg";
import { expect, it } from "vitest";
import { transactWithin } from "./budget.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("section 3: discard client if COMMIT acknowledgement times out", async () => {
  const suite = await isolatedDatabase();
  const pool = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1, query_timeout: 300 });
  try {
    await suite.pool.query(`
      CREATE TABLE ack_probe (id int);
      CREATE FUNCTION pause_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.8); RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER pause AFTER INSERT ON ack_probe DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION pause_commit();
    `);
    const pid = (await pool.query("SELECT pg_backend_pid() AS id")).rows[0].id;
    await expect(transactWithin(pool, 2000, db => db.query("INSERT INTO ack_probe VALUES (1)")))
      .rejects.toThrow();
    await new Promise(resolve => setTimeout(resolve, 900));
    const next = (await pool.query("SELECT pg_backend_pid() AS id")).rows[0].id;
    console.log({pid, next, stored: (await suite.pool.query("SELECT * FROM ack_probe")).rowCount});
    expect(next).not.toBe(pid);
  } finally {
    await pool.end();
    await suite.close();
  }
}, 15000);
