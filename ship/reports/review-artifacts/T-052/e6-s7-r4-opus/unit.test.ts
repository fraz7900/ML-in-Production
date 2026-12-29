// Opus, closing look: the watcher and the journal by themselves. It prints what each trial saw; the few expects are the
// claims of the repair. "BLIND" is the word that stops a run.
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";
import { expect, it } from "vitest";
import { journal } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-journal.js";
import { database } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const age = process.env.S7_AGE;
const print = (what: string, value: unknown) =>
  appendFileSync(`${dirname(fileURLToPath(import.meta.url))}/unit-${age}.txt`, `${what}: ${JSON.stringify(value, null, 1)}\n`);
const set = (n: number) => `UPDATE flips SET n = ${n}`;
const twice = "DO $$ BEGIN UPDATE flips SET n = 7; COMMIT; UPDATE flips SET n = 0; COMMIT; RAISE EXCEPTION 'after two'; END $$";

it("the watcher", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  try {
    const db = await database(eyes);
    await eyes.query("CREATE TABLE flips (n int)");
    await eyes.query("INSERT INTO flips VALUES (0)");
    await eyes.query("CREATE TABLE late (n int, UNIQUE (n) DEFERRABLE INITIALLY DEFERRED)");
    await eyes.query("CREATE TABLE marks (n int)");
    await eyes.query("CREATE FUNCTION mark() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO marks VALUES (NEW.n); RETURN NULL; END $$");
    await eyes.query("CREATE TRIGGER mark AFTER UPDATE ON flips FOR EACH ROW EXECUTE FUNCTION mark()");
    await eyes.query("CREATE PROCEDURE twice() LANGUAGE plpgsql AS $$ BEGIN UPDATE flips SET n = 7; COMMIT; UPDATE flips SET n = 0; COMMIT; RAISE EXCEPTION 'call after two'; END $$");
    const found: Record<string, unknown> = {};
    async function trial(name: string, run: (c: PoolClient, p: Pool) => Promise<unknown>) {
      await eyes.query("TRUNCATE marks");
      const of = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1 });      // always a new connection
      const saw: string[] = [];
      const pool = db.watched(of, async (blind) => {
        saw.push(blind ? blind.replace("the watcher cannot follow: ", "BLIND ") : "look");
      });
      const errors: string[] = [];
      try {
        const c = await pool.connect();
        const quiet = Object.create(c, { query: { value: async (...args: [string]) => {
          try { return await c.query(...args); } catch (error) { errors.push((error as Error).message); return undefined; }
        } } }) as PoolClient;
        try { await run(quiet, pool); } catch (error) { errors.push(`run: ${(error as Error).message}`); }
        await c.query("ROLLBACK").catch(() => undefined);
        c.release();
      } finally { await of.end(); }
      const committed = (await eyes.query("SELECT n FROM marks")).rows.map((r) => r.n);
      found[name] = { saw, errors, committed };
      await eyes.query("UPDATE flips SET n = 0");
    }
    await trial("first statement of a new connection: DO that commits and raises", (c) => c.query(twice));
    await trial("CALL that commits and raises", (c) => c.query("CALL twice()"));
    await trial("extended protocol: the same DO with an empty value list", (c) =>
      (c.query as (t: string, v: unknown[]) => Promise<unknown>)(twice, []));
    await trial("inside a transaction: the DO", async (c) => { await c.query("BEGIN"); await c.query(twice); });
    await trial("inside a transaction: the CALL", async (c) => { await c.query("BEGIN"); await c.query("CALL twice()"); });
    await trial("inside a transaction: DO with an own handler for the refused COMMIT", async (c) => { await c.query("BEGIN");
      await c.query("DO $$ BEGIN UPDATE flips SET n = 7; BEGIN COMMIT; EXCEPTION WHEN OTHERS THEN NULL; END; RAISE EXCEPTION 'x'; END $$"); });
    await trial("after COMMIT AND CHAIN: the DO", async (c) => { await c.query("BEGIN"); await c.query("COMMIT AND CHAIN"); await c.query(twice); });
    await trial("in a failed transaction: the DO", async (c) => { await c.query("BEGIN"); await c.query("SELECT 1/0"); await c.query(twice); });
    await trial("multi: ROLLBACK, then the DO, in one text", async (c) => { await c.query("BEGIN"); await c.query(`ROLLBACK; ${twice}`); });
    await trial("COMMIT refused by a deferred rule, alone", async (c) => { await c.query("BEGIN");
      await c.query("INSERT INTO late VALUES (1), (1)"); await c.query("COMMIT"); });
    await trial("at once: COMMIT and the DO", async (c) => { await c.query("BEGIN"); await c.query(set(3));
      await Promise.all([c.query("COMMIT"), c.query(twice)]); });
    await trial("at once: ROLLBACK and the DO", async (c) => { await c.query("BEGIN");
      await Promise.all([c.query("ROLLBACK"), c.query(twice)]); });
    await trial("at once: a COMMIT that is refused, and the DO", async (c) => { await c.query("BEGIN");
      await c.query("INSERT INTO late VALUES (1), (1)"); await Promise.all([c.query("COMMIT"), c.query(twice)]); });
    await trial("at once: BEGIN and an ordinary refused statement", (c) => Promise.all([c.query("BEGIN"), c.query("SELECT 1/0")]));
    await trial("idle: an ordinary refused UPDATE", (c) => c.query("UPDATE flips SET n = 1/0"));
    await trial("transaction: an ordinary refused UPDATE, rolled back", async (c) => { await c.query("BEGIN");
      await c.query("UPDATE flips SET n = 1/0"); await c.query("ROLLBACK"); });
    await trial("transaction: refused to a savepoint, then committed", async (c) => { await c.query("BEGIN");
      await c.query("SAVEPOINT s"); await c.query("UPDATE flips SET n = 1/0"); await c.query("ROLLBACK TO SAVEPOINT s");
      await c.query(set(5)); await c.query("COMMIT"); });
    print("WATCHER", found);
    const of = (name: string) => found[name] as { saw: string[]; committed: number[] };
    // The sentence "inside a transaction nothing can".
    for (const name of Object.keys(found).filter((n) => n.startsWith("inside"))) expect(of(name).committed, name).toEqual([]);
    if (age === "new") {
      for (const name of ["first statement of a new connection: DO that commits and raises", "CALL that commits and raises",
        "extended protocol: the same DO with an empty value list", "at once: COMMIT and the DO"]) {
        expect(of(name).committed.length, name).toBeGreaterThan(1);
        expect(of(name).saw.some((s) => s.startsWith("BLIND")), name).toBe(true);
      }
    }
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);

it("the journal", async () => {
  const suite = await isolatedDatabase();
  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
  try {
    const db = await database(eyes);
    const log = await journal(eyes);
    const kinds = (await eyes.query(`SELECT t.tgname, t.tgenabled, count(*)::int AS n FROM pg_trigger t JOIN pg_class c
      ON c.oid = t.tgrelid WHERE c.relnamespace = current_schema()::regnamespace AND t.tgname IN ('s7_rows', 's7_all')
      GROUP BY 1, 2 ORDER BY 1, 2`)).rows;
    const tables = (await eyes.query(`SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = current_schema()::regnamespace
      AND relkind IN ('r', 'p') AND relname <> 's7_journal'`)).rows[0].n;
    print("TRIGGERS", { kinds, tables });

    // the setting: on every connection of the test's pool and one of the app, after a good and after a failed move
    const setting = async (of: Pool) => {
      const two = [await of.connect(), await of.connect()];
      const got = [];
      for (const c of two) got.push((await c.query(`SELECT current_setting('s7.moving', true) AS moving,
        current_setting('session_replication_role') AS role`)).rows[0]);
      two.forEach((c) => c.release());
      return got;
    };
    const mark0 = await log.mark();
    await db.move(1);
    const good = await setting(eyes);
    const failed = await db.move(Number.NaN).then(() => "no error", (e: Error) => e.message);
    print("SETTING", { good, failed, afterFailed: await setting(eyes), app: await setting(suite.pool),
      journalOfMoves: (await log.since(mark0)).length });

    // what the line's writes look like: [op, onward]
    const c = await eyes.connect();
    const seen: Record<string, unknown> = {};
    async function trial(name: string, ...texts: string[]) {
      await c.query("DELETE FROM erase_line");
      await c.query("INSERT INTO erase_line VALUES (1, '2026-01-01 00:00:00.000500+00')");
      const mark = await log.mark();
      for (const text of texts) await c.query(text);
      const writes = (await log.since(mark)) as { op: string; onward?: boolean; was: { line: string } | null; became: { line: string } | null }[];
      seen[name] = writes.map((w) => `${w.op} ${age === "new" ? w.onward
        : w.op === "UPDATE" && Date.parse(w.became!.line) >= Date.parse(w.was!.line)}`);
    }
    const by = (what: string) => `UPDATE erase_line SET line = line ${what}`;
    await trial("unchanged", by(""));
    await trial("1 us on", by("+ interval '1 microsecond'"));
    await trial("1 us back, same millisecond", by("- interval '1 microsecond'"));
    await trial("501 us back, over the millisecond", by("- interval '501 microseconds'"));
    await trial("on and back in one transaction", "BEGIN", by("+ interval '5 microseconds'"), by("- interval '5 microseconds'"), "COMMIT");
    await trial("DELETE and INSERT", "DELETE FROM erase_line", "INSERT INTO erase_line VALUES (1, '2026-01-02 00:00:00+00')");
    await trial("TRUNCATE and INSERT", "TRUNCATE erase_line", "INSERT INTO erase_line VALUES (1, '2026-01-02 00:00:00+00')");
    await trial("infinity and back", "UPDATE erase_line SET line = 'infinity'", "UPDATE erase_line SET line = '2026-01-02 00:00:00+00'");
    await trial("-infinity", "UPDATE erase_line SET line = '-infinity'");
    await trial("another time zone, 1 us back", "SET TimeZone = 'Asia/Karachi'", by("- interval '1 microsecond'"), "RESET TimeZone");
    await trial("another time zone, on", "SET TimeZone = 'America/New_York'", by("+ interval '1 microsecond'"), "RESET TimeZone");
    await c.query("ALTER TABLE erase_line ALTER COLUMN line DROP NOT NULL");
    await trial("emptied", "UPDATE erase_line SET line = NULL");
    await trial("in replica mode, 1 us back", "BEGIN", "SET LOCAL session_replication_role = replica", by("- interval '1 microsecond'"), "COMMIT");
    await trial("TRUNCATE in replica mode", "BEGIN", "SET LOCAL session_replication_role = replica", "TRUNCATE erase_line", "COMMIT");
    c.release();
    print("LINE", seen);
    if (age === "new") {
      expect(kinds).toEqual([{ tgname: "s7_all", tgenabled: "A", n: tables }, { tgname: "s7_rows", tgenabled: "A", n: tables }]);
      expect(seen["1 us back, same millisecond"]).toEqual(["UPDATE false"]);
      expect(seen["TRUNCATE in replica mode"]).toHaveLength(1);
    }
  } finally { await eyes.end(); await suite.close(); }
}, 60_000);
