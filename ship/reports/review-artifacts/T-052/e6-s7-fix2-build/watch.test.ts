// Trials of the watcher and the journal by themselves. `it`, `expect` are vitest globals. S7_OLD=1 gives the old files.
import { Pool, type PoolClient } from "pg";
import { journal } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-journal.js";
import { database } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { world } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-world.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it("watcher", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  try {
    const db = await database(eyes);
    await eyes.query("CREATE TABLE flips (n int)");
    await eyes.query("INSERT INTO flips VALUES (0)");
    const found: Record<string, string> = {};
    async function trial(name: string, run: (c: PoolClient, p: Pool) => Promise<unknown>, of: Pool = suite.pool) {
      const saw: string[] = [];
      const pool = db.watched(of, async (blind) => {
        saw.push(blind ? blind.replace("the watcher cannot follow: ", "BLIND ")
          : String((await eyes.query("SELECT n FROM flips")).rows[0].n));
      });
      const client = await pool.connect();
      let broken = false;
      try { await run(client, pool); } catch (error) {
        broken = true;
        saw.push(`threw ${(error as Error).message.slice(0, 30)}`);
      } finally { client.release(broken ? new Error("broken") : undefined); }
      await eyes.query("UPDATE flips SET n = 0");
      found[name] = saw.join(", ");
    }
    const all = (...texts: string[]) => async (c: PoolClient) => { for (const t of texts) await c.query(t); };
    const set = (n: number) => `UPDATE flips SET n = ${n}`;
    await trial("plain", all("BEGIN", set(7), "COMMIT"));
    await trial("END", all("BEGIN", set(7), "END", set(0)));
    await trial("comment before COMMIT", all("BEGIN", set(7), "/* done */ COMMIT"));
    await trial("COMMIT AND CHAIN", all("BEGIN", set(7), "COMMIT AND CHAIN", set(0), "ROLLBACK"));
    await trial("DO with commits", all(`DO $$ BEGIN UPDATE flips SET n = 7; COMMIT; END $$`));
    await trial("batch", all("UPDATE flips SET n = 7; UPDATE flips SET n = 0"));
    await trial("alias with a semicolon", all(`SELECT 1 AS "batch; number"`));
    await trial("savepoint and rolled back", all("BEGIN", "SAVEPOINT s", set(3), "ROLLBACK TO SAVEPOINT s", "ROLLBACK"));
    await trial("server error, idle", all("SELECT 1/0"));
    await trial("server error inside a transaction", all("BEGIN", "SELECT 1/0"));
    await trial("error after a statement", all("UPDATE flips SET n = 7; SELECT 1/0"));
    await trial("connection killed", all("SELECT pg_terminate_backend(pg_backend_pid())"));
    await trial("pool query", (_c, p) => p.query(set(7)));
    const losing = Object.create(suite.pool, { connect: { value: async () => {
      const c = await suite.pool.connect();
      return Object.create(c, { release: { value: (e?: Error) => c.release(e) }, query: { value: async (text: string) => {
        const r = await c.query(text);
        if (text === "COMMIT") throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
        return r;
      } } });
    } } }) as Pool;
    await trial("reset during COMMIT", all("BEGIN", set(7), "COMMIT"), losing);
    process.stdout.write(`WATCHER ${JSON.stringify(found, null, 1)}\n`);
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);

it.skipIf(process.env.S7_OLD)("journal: rolled back leaves nothing, a write undone and a TRUNCATE stay", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  try {
    const log = await journal(eyes);
    const mark = await log.mark();
    const seen = async () => (await log.since(mark)).map((w) => `${w.t} ${w.op}`);
    const c = await eyes.connect();
    await c.query("BEGIN");
    await c.query("UPDATE erase_line SET line = line + interval '1 hour'");
    await c.query("ROLLBACK");
    c.release();
    expect(await seen()).toEqual([]);
    await eyes.query("UPDATE erase_line SET line = line");
    expect(await seen()).toEqual([]);
    await eyes.query("UPDATE erase_line SET line = line + interval '1 hour'");
    await eyes.query("UPDATE erase_line SET line = line - interval '1 hour'");
    await eyes.query("TRUNCATE pair_notice");
    expect(await seen()).toEqual(["erase_line UPDATE", "erase_line UPDATE", "pair_notice TRUNCATE"]);
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);

it.skipIf(process.env.S7_OLD)("a clean-up that fails keeps the first error", async () => {
  const w = await world(0);
  const first = new Error("the first error");
  await w.eyes.end();                                   // so that the clean-up fails on its second end
  const failed = await w.close(first).then(() => undefined, (error: unknown) => error) as AggregateError;
  process.stdout.write(`CLEANUP ${failed.message} | ${String((failed.errors as Error[])[1])}\n`);
  expect(failed.cause).toBe(first);
  expect(failed.errors).toHaveLength(2);
}, 60_000);
