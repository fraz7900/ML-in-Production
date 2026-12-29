// Opus, round 3: the watcher and the journal by themselves, in the ways the builder's own trials do not try.
import type { EventEmitter } from "node:events";

import { Pool, type PoolClient } from "pg";

import { journal } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-journal.js";
import { database } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const show = (what: string, value: unknown) => process.stdout.write(`${what} ${JSON.stringify(value, null, 1)}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("watcher", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  // The app's own pool has these listeners too (createAppPool).
  suite.pool.on("connect", (c) => { if (!c.listenerCount("error")) c.on("error", () => undefined); });
  suite.pool.on("error", () => undefined);
  try {
    const db = await database(eyes);
    await eyes.query("CREATE TABLE flips (n int)");
    await eyes.query("INSERT INTO flips VALUES (0)");
    await eyes.query("CREATE TABLE parent (id int PRIMARY KEY)");
    await eyes.query("CREATE TABLE child (id int REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED)");
    await eyes.query("CREATE FUNCTION bump(k int) RETURNS int LANGUAGE sql AS 'UPDATE flips SET n = k RETURNING n'");
    const found: Record<string, string> = {};
    async function trial(name: string, run: (c: PoolClient, p: Pool) => Promise<unknown>) {
      const saw: string[] = [];
      const pool = db.watched(suite.pool, async (blind) => {
        saw.push(blind ? blind.replace("the watcher cannot follow: ", "BLIND ")
          : String((await eyes.query("SELECT n FROM flips")).rows[0].n));
      });
      const client = await pool.connect();
      let broken = false;
      const done = (async () => {
        try { await run(client, pool); } catch (error) { broken = true; saw.push(`threw ${(error as Error).message.slice(0, 60)}`); }
        return true;
      })();
      if (!await Promise.race([done, sleep(8_000).then(() => false)])) { broken = true; saw.push("HANGS"); }
      client.release(broken ? new Error("broken") : undefined);
      await eyes.query("UPDATE flips SET n = 0");
      found[name] = saw.join(", ");
    }
    const set = (n: number) => `UPDATE flips SET n = ${n}`;
    const all = (...texts: string[]) => async (c: PoolClient) => { for (const t of texts) await c.query(t); };
    const failing = async (c: PoolClient, text: string) => { await c.query(text).then(() => { throw new Error("did not fail"); }, () => undefined); };
    await trial("rollback and chain, then a commit", all("BEGIN", set(7), "ROLLBACK AND CHAIN", set(3), "COMMIT"));
    await trial("error in a transaction, then COMMIT", async (c) => { await c.query("BEGIN"); await c.query(set(7)); await failing(c, "SELECT 1/0"); await c.query("COMMIT"); });
    await trial("error, back to a savepoint, COMMIT", async (c) => { await all("BEGIN", set(7), "SAVEPOINT s")(c); await failing(c, "SELECT 1/0"); await all("ROLLBACK TO SAVEPOINT s", "COMMIT")(c); });
    await trial("deferred constraint fails at COMMIT", all("BEGIN", set(7), "INSERT INTO child VALUES (1)", "COMMIT"));
    await trial("deferred constraint fails, autocommit", all("INSERT INTO child VALUES (1)"));
    await trial("statement_timeout in a transaction, ROLLBACK", async (c) => { await all("BEGIN", "SET LOCAL statement_timeout = 50")(c); await failing(c, "SELECT pg_sleep(1)"); await c.query("ROLLBACK"); });
    await trial("read timeout of the driver", async (c) => { await c.query({ text: "SELECT pg_sleep(1)", query_timeout: 50 } as never); });
    const pid = async (c: PoolClient) => (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
    await trial("ended from outside in a transaction", async (c) => { await c.query("BEGIN"); const p = await pid(c); await c.query(set(7)); await eyes.query("SELECT pg_terminate_backend($1)", [p]); await sleep(100); await c.query("COMMIT"); });
    await trial("ended from outside in a statement", async (c) => { const p = await pid(c); setTimeout(() => void eyes.query("SELECT pg_terminate_backend($1)", [p]), 100); await c.query("SELECT pg_sleep(3)"); });
    await trial("EXPLAIN ANALYZE of a write", all(`EXPLAIN ANALYZE ${set(7)}`));
    await trial("a function in a SELECT that writes", all("SELECT bump(5)"));
    await trial("a WITH that writes", all("WITH w AS (UPDATE flips SET n = 6 RETURNING n) SELECT * FROM w"));
    await trial("with parameters", async (c) => { await c.query("UPDATE flips SET n = $1", [4]); });
    await trial("pool query with an error", async (_c, p) => { await p.query("SELECT 1/0"); });
    await trial("empty query", all(""));
    await trial("two at once on one client", async (c) => { await Promise.all([c.query(set(1)), c.query(set(2))]); });
    show("WATCHER3", found);
    // no listener is left behind
    const plain = await suite.pool.connect();
    const wire = (plain as unknown as { connection: EventEmitter }).connection;
    const names = ["commandComplete", "readyForQuery", "end", "error"];
    const countNow = () => names.map((n) => wire.listenerCount(n));
    const start = countNow();
    const only = Object.create(suite.pool, { connect: { value: async () => plain } }) as Pool;
    const c = await db.watched(only, async () => undefined).connect();
    for (let i = 0; i < 40; i++) { await c.query("SELECT 1"); await c.query("SELECT 1/0").catch(() => undefined); }
    show("LISTENERS", { start, end: countNow() });
    expect(countNow()).toEqual(start);
    plain.release();
  } finally { await eyes.end(); await suite.close(); }
}, 90_000);

it.skipIf(process.env.S7_OLD)("journal", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 4 });
  try {
    const log = await journal(eyes);
    const found: Record<string, unknown> = {};
    const trial = async (name: string, run: () => Promise<unknown>) => {
      const mark = await log.mark();
      await run();
      found[name] = (await log.since(mark)).map((w) => `${w.t} ${w.op}`);
    };
    const step = "UPDATE erase_line SET line = line + interval '1 hour'";
    await trial("undone inside one transaction", async () => { const c = await eyes.connect(); await c.query("BEGIN"); await c.query(step); await c.query("UPDATE erase_line SET line = line - interval '1 hour'"); await c.query("COMMIT"); c.release(); });
    await trial("replica mode", async () => { const c = await eyes.connect(); await c.query("SET session_replication_role = replica"); await c.query(step); await c.query("RESET session_replication_role"); c.release(); });
    await trial("a table made later", async () => { await eyes.query("CREATE TABLE later (n int)"); await eyes.query("INSERT INTO later VALUES (1)"); });
    await trial("a cascade", async () => { await eyes.query("DELETE FROM erase_line"); });
    // numbers out of order: the write starts before the mark and commits after it
    const c = await eyes.connect();
    await c.query("BEGIN"); await c.query("INSERT INTO erase_line (id, line) VALUES (1, now())");
    await eyes.query("TRUNCATE pair_notice");
    const mark = await log.mark();
    await c.query("COMMIT"); c.release();
    found["open at the mark, committed after"] = { mark, seen: (await log.since(mark)).map((w) => `${w.t} ${w.op}`) };
    show("JOURNAL3", found);
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);
