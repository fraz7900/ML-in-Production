// Opus, S7 round 5: `watched` and the journal by themselves, at the old and the new head (S7_AGE). It prints what each
// trial saw; the expects at the end are the claims of the repair and hold for "new" only.
import { Pool, type PoolClient } from "pg";
import { expect, it } from "vitest";
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { journal } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-journal.js";
import { database } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const age = process.env.S7_AGE;
const print = (what: string, value: unknown) => process.stdout.write(`${age} ${what}: ${JSON.stringify(value)}\n`);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const set = (n: number) => `UPDATE flips SET n = ${n}`;
const twice = "DO $$ BEGIN UPDATE flips SET n = 7; COMMIT; UPDATE flips SET n = 0; COMMIT; RAISE EXCEPTION 'after two'; END $$";
const OVERLAP = "second query on a connection";

it("the watcher", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  const found: Record<string, { saw: string[]; notes: unknown[]; committed: number[] }> = {};
  try {
    const db = await database(eyes);
    await eyes.query("CREATE TABLE flips (n int)");
    await eyes.query("INSERT INTO flips VALUES (0)");
    await eyes.query("CREATE TABLE late (n int, UNIQUE (n) DEFERRABLE INITIALLY DEFERRED)");
    await eyes.query("CREATE TABLE marks (n int)");
    await eyes.query("CREATE FUNCTION mark() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO marks VALUES (NEW.n); RETURN NULL; END $$");
    await eyes.query("CREATE TRIGGER mark AFTER UPDATE ON flips FOR EACH ROW EXECUTE FUNCTION mark()");
    /** `slow`: how long each look or word takes, as the snapshots of the real world do. */
    async function trial(name: string, run: (p: Pool, note: (x: unknown) => void, saw: string[]) => Promise<unknown>,
      { slow = 0, max = 1, timeout = undefined as number | undefined } = {}) {
      await eyes.query("TRUNCATE marks");
      const of = new Pool({ connectionString: suite.config.DATABASE_URL, max, query_timeout: timeout });
      of.on("error", () => undefined);
      of.on("connect", (c) => c.on("error", () => undefined));
      const saw: string[] = [];
      const notes: unknown[] = [];
      const pool = db.watched(of, async (blind) => {
        saw.push(blind ? `BLIND ${blind.replace("the watcher cannot follow: ", "")}` : "look");
        if (slow) await wait(slow);
      });
      try { await run(pool, (x) => notes.push(x), saw); } catch (error) { notes.push(`run: ${(error as Error).message}`); }
      await wait(50);
      await of.end();
      found[name] = { saw, notes, committed: (await eyes.query("SELECT n FROM marks")).rows.map((r) => r.n) };
      print(name, found[name]);
      await eyes.query("UPDATE flips SET n = 0");
    }
    const ok = (p: Promise<unknown>) => p.then(() => "ok", (e: Error & { code?: string }) => e.code ?? e.message);
    const refused = async (c: PoolClient) => { await c.query("BEGIN"); await c.query("INSERT INTO late VALUES (1), (1)"); };

    await trial("red: DO behind a refused COMMIT", async (p, note) => { const c = await p.connect(); await refused(c);
      note(await Promise.all([ok(c.query("COMMIT")), ok(c.query(twice))])); c.release(); });
    await trial("red: the same, given back and taken by connect", async (p, note) => { const c = await p.connect();
      await refused(c); const first = ok(c.query("COMMIT")); c.release(); const d = await p.connect();
      note(await Promise.all([first, ok(d.query(twice))])); d.release(); });
    await trial("red: the same, given back and taken by pool.query", async (p, note) => { const c = await p.connect();
      await refused(c); const first = ok(c.query("COMMIT")); c.release();
      note(await Promise.all([first, ok(p.query(twice))])); });
    await trial("red: sent while the owed look of a COMMIT is under way", async (p, note, saw) => { const c = await p.connect();
      await c.query("BEGIN"); await c.query(set(3)); const first = ok(c.query("COMMIT"));
      while (!saw.length) await wait(1); note(await Promise.all([ok(c.query("SELECT 1")), first])); c.release(); }, { slow: 60 });
    // Freed too early? The first ends while the second still runs, then a third is sent.
    await trial("three: the third after the first ended, the second still runs", async (p, note, saw) => { const c = await p.connect();
      const first = ok(c.query("SELECT pg_sleep(0.1)")); const second = ok(c.query("SELECT pg_sleep(0.4)"));
      note(await first); const n = saw.length; const third = ok(c.query(twice)); note(await Promise.all([second, third]));
      note({ beforeThird: n, wordsOfThird: saw.slice(n) }); c.release(); });
    // Left marked? The first ends while the word about the second is still being said; then one query at a time.
    await trial("left marked: after an overlap, one at a time", async (p, note, saw) => { const c = await p.connect();
      const first = ok(c.query("SELECT 1")); const second = ok(c.query("SELECT 2")); await Promise.all([first, second]);
      const n = saw.length; await c.query("SELECT 3"); await c.query("SELECT 4"); note({ laterWords: saw.slice(n) }); c.release(); },
      { slow: 40 });
    // The same inside a transaction: the first owes no look, so it ends while the word about the second is being said.
    await trial("left marked: the first ends during the word", async (p, note, saw) => { const c = await p.connect();
      await c.query("BEGIN"); const first = ok(c.query("SELECT 1")); const second = ok(c.query("SELECT 2"));
      await Promise.all([first, second]); const n = saw.length; await c.query("SELECT 3"); await c.query("ROLLBACK");
      note({ laterWords: saw.slice(n) }); c.release(); }, { slow: 40 });
    // Healthy: no word at all may come.
    await trial("healthy: an error, then the ROLLBACK, then more", async (p, note) => { const c = await p.connect();
      await c.query("BEGIN"); note(await ok(c.query("SELECT 1/0"))); await c.query("ROLLBACK"); await c.query("SELECT 1");
      c.release(); await p.query("SELECT 2"); });
    await trial("healthy: 60 real transactions and pool.query, one after another, slow looks", async (p) => {
      for (let i = 0; i < 30; i++) {
        await transact(p, async (c) => { await c.query(set(i)); await c.query("SELECT 1"); }, { statementTimeoutMs: 1000, transactionTimeoutMs: 1000 });
        await p.query("SELECT 1");
        await transact(p, async () => { throw new Error("no"); }).catch(() => undefined);
      } }, { slow: 3 });
    await trial("healthy: two whole transactions at once on one connection's pool", (p) => Promise.all([1, 2].map((n) =>
      transact(p, async (c) => { await c.query(set(n)); }))), { slow: 20 });
    await trial("lost: the connection is killed, a new one goes on", async (p, note) => { const c = await p.connect();
      const e = await c.query("SELECT pg_terminate_backend(pg_backend_pid())").then(() => undefined, (x: Error) => x);
      note(e?.message); note(await ok(c.query("SELECT 1"))); c.release(e); await p.query("SELECT 2"); });
    await trial("expired: the client gives up, the server still runs, then a DO", async (p, note) => { const c = await p.connect();
      note(await ok(c.query("SELECT pg_sleep(0.6)"))); note(await ok(c.query(twice))); c.release(new Error("x")); }, { timeout: 250 });
    await trial("reads at once by pool.query, enough connections", (p) => Promise.all([p.query("SELECT 1"), p.query("SELECT 2")]),
      { slow: 30, max: 4 });
    await trial("a read by pool.query while another one's look is under way", async (p, _note, saw) => { const first = p.query("SELECT 1");
      while (!saw.length) await wait(1); await p.query("SELECT 2"); await first; }, { slow: 60, max: 4 });

    if (age === "new") {
      for (const [name, { saw }] of Object.entries(found)) {
        const said = saw.some((s) => s.includes(OVERLAP));
        if (name.startsWith("red:") || name.startsWith("three:")) expect(said, name).toBe(true);
        if (name.startsWith("healthy:")) expect(saw.filter((s) => s.startsWith("BLIND") ), name).toEqual([]);
        if (name.startsWith("lost:")) expect(said, name).toBe(false);
      }
    }
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);

it("the journal", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1 });
  try {
    const db = await database(eyes);
    const log = await journal(eyes);
    const seen: Record<string, number> = {};
    const MOVING = "SET LOCAL s7.moving = 'on'", REPLICA = "SET LOCAL session_replication_role = replica";
    for (const [name, first] of Object.entries({ neither: [], moving: [MOVING], replica: [REPLICA], both: [REPLICA, MOVING],
      "both, local role": [MOVING, "SET LOCAL session_replication_role = local"] })) {
      for (const [kind, sql] of [["row", "UPDATE erase_line SET line = line + interval '1 hour'"], ["truncate", "TRUNCATE pair_notice"]]) {
        const mark = await log.mark();
        await eyes.query("BEGIN");
        for (const text of first) await eyes.query(text);
        await eyes.query(sql!);
        await eyes.query("COMMIT");
        seen[`${name} ${kind}`] = (await log.since(mark)).length;
      }
    }
    const mark = await log.mark();
    await db.move(1);
    seen["a move"] = (await log.since(mark)).length;
    await eyes.query("UPDATE erase_line SET line = line + interval '1 hour'");       // the same connection, after a move
    seen["after a move"] = (await log.since(mark)).length;
    print("JOURNAL", seen);
    if (age === "new") {
      expect(seen).toEqual({ "neither row": 1, "neither truncate": 1, "moving row": 1, "moving truncate": 1, "replica row": 1,
        "replica truncate": 1, "both row": 0, "both truncate": 0, "both, local role row": 1, "both, local role truncate": 1,
        "a move": 0, "after a move": 1 });
    }
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);
