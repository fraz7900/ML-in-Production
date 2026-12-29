// T-056 A4: the third step of the small clean, which takes due files. Only these tests open a kind, in their own schema.
import type { Pool, PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { NoticeCode } from "../logging.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { fileDueSql, runSmallCleanOnce } from "./small-clean.js";

type Ages = { removed?: string; replaced?: string; taken?: string };
const TODAY = "(statement_timestamp() AT TIME ZONE 'UTC')::date";
const pid = (db: PoolClient) => (db as unknown as { processID: number }).processID;

describe.skipIf(skipDbTests)("T-056 A4: the small clean takes due files", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  const open: PoolClient[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = suite.pool;
    await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('a', 'a', '2026-12-16', true)");
    for (const table of ["files", "file_days"]) {
      await pool.query(`ALTER TABLE ${table} DROP CONSTRAINT ${table}_kind;
        ALTER TABLE ${table} ADD CONSTRAINT ${table}_kind CHECK (kind = 'trial')`);
    }
  }, 40_000);
  afterAll(async () => { await suite?.close(); });
  // The healthy line stands 48 hours back; a negative age puts it ahead of the clock.
  const line = (age: string) => pool.query(`INSERT INTO erase_line VALUES (1, now() - $1::interval)
    ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`, [age]);
  beforeEach(async () => {
    await pool.query("DELETE FROM files");
    await pool.query("DELETE FROM file_days");
    await line("48 hours");
  });
  afterEach(async () => {
    for (const db of open.splice(0)) { await db.query("ROLLBACK"); db.release(); }
    await pool.query("DROP TRIGGER IF EXISTS zz_fail ON files; DROP TRIGGER IF EXISTS zz_slow ON file_bytes");
  });

  // A file and its bytes; each mark is given as how long ago it was set.
  const add = (id: string, { removed, replaced, taken }: Ages = {}) => pool.query(
    `WITH b AS (INSERT INTO file_bytes VALUES ($1, '\\x61'))
     INSERT INTO files (id, owner_id, kind, upload_key, digest, size, removed_at, replaced_at, taken_down_at)
     VALUES ($1, 'a', 'trial', $1, 'd', 1, now() - $2::interval, now() - $3::interval, now() - $4::interval)`,
    [id, removed ?? null, replaced ?? null, taken ?? null]);
  const ids = async (sql: string) => (await pool.query<{ id: string }>(sql)).rows.map((row) => row.id).sort();
  const left = async () => {
    const files = await ids("SELECT id FROM files");
    expect(await ids("SELECT file_id AS id FROM file_bytes")).toEqual(files);
    return files;
  };
  // Day counters from `from` to `to` days back.
  const counters = (from: number, to: number) => pool.query(
    `INSERT INTO file_days SELECT 'a', 'trial', ${TODAY} - i, 1 FROM generate_series($1::int, $2::int) i`, [from, to]);
  const backs = async () => (await pool.query<{ back: number }>(
    `SELECT ${TODAY} - day AS back FROM file_days ORDER BY 1`)).rows.map((row) => row.back);
  const run = async (through: Pool = pool) => {
    const words: NoticeCode[] = [];
    await runSmallCleanOnce(through, (word) => words.push(word));
    return words;
  };
  // A second connection, inside a transaction of its own that has run `sql`.
  const second = async (sql: string) => {
    const db = await pool.connect();
    open.push(db);
    await db.query("BEGIN");
    await db.query(sql);
    return db;
  };
  const hold = (id: string) => second(`SELECT 1 FROM files WHERE id = '${id}' FOR UPDATE`);
  // Files `f01` to `f<count>`, all due; the higher the number, the longer.
  const many = (count: number) => pool.query(`WITH f AS (INSERT INTO files (id, owner_id, kind, upload_key, digest, size, removed_at)
    SELECT 'f' || lpad(i::text, 2, '0'), 'a', 'trial', 'k' || i, 'd', 1, now() - interval '49 hours' - i * interval '1 minute'
    FROM generate_series(1, ${count}) i RETURNING id) INSERT INTO file_bytes SELECT id, '\\x61' FROM f`);
  // Makes every statement that deletes more than `rows` files fail, however fast the computer is.
  const failOver = (rows: number) => pool.query(`CREATE OR REPLACE FUNCTION fail_over() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF (SELECT count(*) FROM gone) > TG_ARGV[0]::int THEN RAISE EXCEPTION 'too many rows'; END IF; RETURN NULL; END $$;
    CREATE TRIGGER zz_fail AFTER DELETE ON files REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION fail_over(${rows})`);
  // Real slowness: each deleted file takes this long.
  const slow = (seconds: number) => pool.query(`CREATE OR REPLACE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(${seconds}); RETURN OLD; END $$;
    CREATE TRIGGER zz_slow BEFORE DELETE ON file_bytes FOR EACH ROW EXECUTE FUNCTION slow()`);
  // A pool that shows each statement to `seen` first, which may hold or refuse it; from connect `full` on there is none.
  const tapped = (seen: (sql: string, db: PoolClient) => unknown = () => {}, full = Infinity,
    answered: (sql: string) => unknown = () => {}) => {
    const tap = { connects: 0, connect: async () => {
      if (++tap.connects >= full) throw new Error("no connection");
      const client = await pool.connect();
      const db = Object.create(client) as PoolClient;
      db.query = (async (...args: [string | { text: string }, unknown[]?]) => {
        const sql = typeof args[0] === "string" ? args[0] : args[0].text;
        await seen(sql, client);
        const result = await client.query(...(args as [string, unknown[]?]));
        await answered(sql);
        return result;
      }) as unknown as PoolClient["query"];
      db.release = (error) => client.release(error);
      return db;
    } };
    return tap as unknown as Pool & { connects: number };
  };

  it("takes each mark just after its time and not before, the earlier of two, and never an unmarked file", async () => {
    for (const mark of ["removed", "replaced"] as const) {
      await add(`${mark}-before`, { [mark]: "47 hours 59 minutes" });
      await add(`${mark}-after`, { [mark]: "48 hours 1 minute" });
    }
    await add("taken-before", { taken: "71 hours 59 minutes" });
    await add("taken-after", { taken: "72 hours 1 minute" });
    await add("two-removed", { removed: "49 hours", taken: "1 hour" });
    await add("two-taken", { removed: "1 hour", taken: "73 hours" });
    await add("unmarked");
    expect(await run()).toEqual([]);
    expect(await left()).toEqual(["removed-before", "replaced-before", "taken-before", "unmarked"]);
  });

  it("counts the exact hour by the clock alone, and not yet a mark that stands on the line", async () => {
    expect(fileDueSql).toBeTypeOf("function");
    const due = async (marked: string, at: string) => {
      const columns = ["removed_at", "replaced_at", "taken_down_at"]
        .map((column) => `${column === marked ? at : "NULL::timestamptz"} AS ${column}`);
      return (await pool.query<{ due: boolean }>(`SELECT ${fileDueSql("f")} IS TRUE AS due FROM (SELECT ${columns}) f`))
        .rows[0]!.due;
    };
    for (const [mark, hours] of [["removed_at", 48], ["replaced_at", 48], ["taken_down_at", 72]] as const) {
      const byClock = `statement_timestamp() - interval '${hours} hours'`;
      const onLine = `(SELECT line FROM erase_line) - interval '${hours - 48} hours'`;
      await line("-1 day");
      expect([await due(mark, byClock), await due(mark, `${byClock} + interval '1 microsecond'`)]).toEqual([true, false]);
      await line("96 hours");
      expect([await due(mark, onLine), await due(mark, `${onLine} - interval '1 microsecond'`)]).toEqual([false, true]);
    }
  });

  it("takes nothing while the line stands still or is missing, and nothing too young when it is ahead", async () => {
    await add("removed", { removed: "49 hours" });
    await add("replaced", { replaced: "49 hours" });
    await add("taken", { taken: "73 hours" });
    await line("100 hours");
    await run();
    await pool.query("DELETE FROM erase_line");
    await run();
    expect(await left()).toEqual(["removed", "replaced", "taken"]);
    await pool.query("DELETE FROM files");
    await add("removed", { removed: "47 hours" });
    await add("replaced", { replaced: "47 hours" });
    await add("taken", { taken: "71 hours" });
    await line("-1 day");
    await run();
    expect(await left()).toEqual(["removed", "replaced", "taken"]);
  });

  it("takes at most 50 in a pass, those due longest first", async () => {
    await pool.query(`WITH f AS (INSERT INTO files (id, owner_id, kind, upload_key, digest, size, removed_at)
      SELECT 'f' || i, 'a', 'trial', 'k' || i, 'd', 1, now() - interval '49 hours' - i * interval '1 minute'
      FROM generate_series(1, 50) i RETURNING id) INSERT INTO file_bytes SELECT id, '\\x61' FROM f`);
    // The oldest mark of all and the latest to be due, since a takedown waits 24 hours longer.
    await add("newest", { taken: "72 hours 30 minutes" });
    await run();
    expect(await left()).toEqual(["newest"]);
    await run();
    expect(await left()).toEqual([]);
  });

  it("passes over a locked file without waiting, the oldest included", async () => {
    await add("oldest", { removed: "60 hours" });
    await add("next", { removed: "50 hours" });
    await hold("oldest");
    expect(await run()).toEqual([]);
    expect(await left()).toEqual(["oldest"]);
  });

  it("never deletes a file whose takedown an undo emptied, when the undo came first", async () => {
    await add("undone", { taken: "73 hours" });
    const undo = await second("UPDATE files SET taken_down_at = NULL WHERE id = 'undone'");
    expect(await run()).toEqual([]);
    await undo.query("COMMIT");
    await run();
    expect(await left()).toEqual(["undone"]);
  });

  it("makes an undo wait for a delete under way, and it then finds no file", async () => {
    await add("going", { taken: "73 hours" });
    let release!: () => void, cleaner: number | undefined, deleting = false;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const pass = run(tapped(async (sql, db) => {
      if (sql.includes("DELETE FROM files")) deleting = true;
      else if (deleting && sql === "COMMIT" && !cleaner) { cleaner = pid(db); await held; }
    }));
    try {
      await expect.poll(() => cleaner).toBeDefined();
      const undo = await second("SELECT 1");
      const undone = undo.query("UPDATE files SET taken_down_at = NULL WHERE id = 'going'");
      await expect.poll(async () => (await pool.query("SELECT pg_blocking_pids($1) AS by", [pid(undo)])).rows[0].by)
        .toEqual([cleaner]);
      release();
      expect([(await undone).rowCount, await pass, await left()]).toEqual([0, [], []]);
    } finally {
      release();
      await pass;
    }
  });

  it.each([[2, "small_clean_failed"], [3, "file_clean_failed"], [4, "file_clean_failed"]] as const)(
    "leaves out the rest when connect %i gets no connection", async (full, word) => {
      await add("late", { removed: "100 hours" });
      const through = tapped(undefined, full);
      expect([await run(through), through.connects]).toEqual([[word], full]);
      expect(await left()).toEqual(full === 4 ? [] : ["late"]);
    });

  // A failed delete of files takes one connection more, for the small try.
  it.each([
    ["account_erasures", ["small_clean_failed"], [], 4],
    ["FROM invitations", ["small_clean_failed"], [], 4],
    ["DELETE FROM files", ["file_clean_failed", "files_clean_late"], ["due"], 5],
    // Both tries and the late check fail: still one word.
    ["FROM files", ["file_clean_failed"], ["due"], 5],
  ] as const)("goes on after a failed statement on %s, and says it once", async (text, words, stays, connects) => {
    await add("due", { removed: "100 hours" });
    const through = tapped((sql) => { if (sql.includes(text)) throw new Error("statement failed"); });
    expect([await run(through), through.connects]).toEqual([words, connects]);
    expect(await left()).toEqual(stays);
  });

  it("after a failed batch takes the 5 files due longest, and still says that it failed", async () => {
    await many(12);
    await failOver(5);
    const limits: unknown[] = [];
    const through = tapped(async (sql, db) => {
      if (sql.includes("DELETE FROM files")) limits.push((await db.query(
        "SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock")).rows[0]);
    });
    expect([await run(through), through.connects]).toEqual([["file_clean_failed"], 5]);
    expect(await left()).toEqual(["f01", "f02", "f03", "f04", "f05", "f06", "f07"]);
    expect(limits).toEqual(Array(2).fill({ statement: "1s", lock: "250ms" }));
  });

  it("gets 50 slow files smaller step by step", async () => {
    await many(50);
    // 50 files need 3 s against a limit of 1 s, and 5 need 0.3 s.
    await slow(0.06);
    for (const stay of [45, 40]) {
      expect(await run()).toEqual(["file_clean_failed"]);
      expect(await left()).toHaveLength(stay);
    }
  });

  it("says one word and keeps every file when the small try fails too", async () => {
    await many(8);
    await failOver(0);
    const through = tapped();
    expect([await run(through), through.connects]).toEqual([["file_clean_failed"], 5]);
    expect(await left()).toHaveLength(8);
  });

  it("ends the pass when the small try gets no connection", async () => {
    await add("late", { removed: "100 hours" });
    await failOver(0);
    const through = tapped(undefined, 4);
    expect([await run(through), through.connects]).toEqual([["file_clean_failed"], 4]);
    expect(await left()).toEqual(["late"]);
  });

  it("deletes once when the batch succeeds", async () => {
    await many(8);
    let deletes = 0;
    const through = tapped((sql) => { if (sql.includes("DELETE FROM files")) deletes++; });
    expect([await run(through), through.connects, deletes]).toEqual([[], 4, 1]);
    expect(await left()).toEqual([]);
  });

  it.each([["removed", "71 hours", "73 hours"], ["replaced", "71 hours", "73 hours"], ["taken", "95 hours", "97 hours"]])(
    "says a %s file is late only when it has been due for more than a day", async (mark, within, beyond) => {
      await add("within", { [mark]: within });
      await hold("within");
      expect(await run()).toEqual([]);
      await add("beyond", { [mark]: beyond });
      await hold("beyond");
      expect(await run()).toEqual(["files_clean_late"]);
    });

  it("moves only the clock back for the late word, and not the line", async () => {
    // A line that has fallen behind: the file is due by it, and more than a day late by the clock.
    await line("100 hours");
    await add("behind", { removed: "110 hours" });
    await hold("behind");
    expect(await run()).toEqual(["files_clean_late"]);
  });

  // pg gives a cut socket or a late answer no SQLSTATE, so the code of the error must not matter (F-T-056-360).
  const LOST = [["with an SQLSTATE", { code: "08006" }], ["without a code", {}]] as const;
  const lost = (extra: object) => Object.assign(new Error("connection lost"), extra);

  it.each(LOST)("takes no second batch when the answer to the COMMIT of the first is lost, %s (F-T-056-350)", async (_, extra) => {
    await many(60);
    const through: Pool & { connects: number } = tapped(undefined, Infinity, (sql) => {
      if (sql === "COMMIT" && through.connects === 3) throw lost(extra);
    });
    expect([await run(through), through.connects]).toEqual([["file_clean_failed"], 4]);
    expect(await left()).toHaveLength(10);
  });

  it("makes no small try when the COMMIT fails before it is sent; the next pass takes the files", async () => {
    await many(8);
    const through: Pool & { connects: number } = tapped((sql) => {
      if (sql === "COMMIT" && through.connects === 3) throw lost(LOST[0][1]);
    });
    expect([await run(through), through.connects]).toEqual([["file_clean_failed"], 4]);
    // The server lets the locks go once it sees the connection gone.
    await expect.poll(async () => (await pool.query("SELECT 1 FROM files FOR UPDATE SKIP LOCKED")).rowCount,
      { timeout: 5_000 }).toBe(8);
    expect(await run()).toEqual([]);
    expect(await left()).toEqual([]);
  });

  // A pass that also keeps the code of each statement that failed; `zone` sets the time zone inside each transaction.
  const codesOf = async (zone?: string, zones: string[] = []) => {
    const codes: string[] = [];
    const through = { connect: async () => {
      const client = await pool.connect();
      const db = Object.create(client) as PoolClient;
      db.query = (async (...args: [string | { text: string }, unknown[]?]) => {
        try {
          const result = await client.query(...(args as [string, unknown[]?]));
          const sql = typeof args[0] === "string" ? args[0] : args[0].text;
          if (zone && sql.startsWith("SET LOCAL")) {
            await client.query(`SET LOCAL TIME ZONE '${zone}'`);
            zones.push((await client.query<{ TimeZone: string }>("SHOW TimeZone")).rows[0]!.TimeZone);
          }
          return result;
        } catch (error) {
          codes.push((error as { code: string }).code);
          throw error;
        }
      }) as unknown as PoolClient["query"];
      db.release = (error) => client.release(error);
      return db;
    } } as unknown as Pool;
    return { words: await run(through), codes };
  };

  it("gives up each try after one second", async () => {
    await add("slow", { removed: "49 hours" });
    await slow(1.6);
    expect(await codesOf()).toEqual({ words: ["file_clean_failed"], codes: ["57014", "57014"] });
    expect(await left()).toEqual(["slow"]);
  });

  it("waits in each try at most the lock limit for bytes that somebody holds", async () => {
    await add("held", { removed: "49 hours" });
    await second("SELECT 1 FROM file_bytes WHERE file_id = 'held' FOR KEY SHARE");
    expect(await codesOf()).toEqual({ words: ["file_clean_failed"], codes: ["55P03", "55P03"] });
  });

  // At every hour the day of one of the two zones is not the UTC day.
  it.each(["Pacific/Kiritimati", "Etc/GMT+12"])("counts the day of a counter in UTC, also in a session of %s", async (zone) => {
    await counters(0, 3);
    const zones: string[] = [];
    expect(await codesOf(zone, zones)).toEqual({ words: [], codes: [] });
    expect(zones).toContain(zone);
    expect(await backs()).toEqual([0, 1]);
  });

  it("takes at most 500 counters also when each has an owner of its own", async () => {
    await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'z' || i, 'z' || i, '2026-12-16', true FROM generate_series(1, 501) i`);
    await pool.query(`INSERT INTO file_days SELECT 'z' || i, 'trial', ${TODAY} - 5, 1 FROM generate_series(1, 501) i`);
    expect(await run()).toEqual([]);
    expect(await backs()).toHaveLength(1);
  });

  it("says nothing about an old mark that the erase line has not passed yet, and keeps the file", async () => {
    await line("120 hours");
    await add("ahead-of-line", { removed: "100 hours" });
    expect(await run()).toEqual([]);
    expect(await left()).toEqual(["ahead-of-line"]);
  });

  // Refuses the batch before it reaches the server, so that the small try runs; `then` sees every later statement.
  const batchRefused = (then: (sql: string, db: PoolClient) => unknown = () => {}) => {
    let deletes = 0;
    return tapped(async (sql, db) => {
      if (sql.includes("DELETE FROM files") && ++deletes === 1) throw new Error("statement failed");
      await then(sql, db);
    });
  };

  it("says one word when the small try works and the last step then fails", async () => {
    await add("due", { removed: "49 hours" });
    const through = batchRefused((sql) => { if (sql.includes("DELETE FROM file_days")) throw new Error("failed"); });
    expect([await run(through), through.connects, await left()]).toEqual([["file_clean_failed"], 5, []]);
  });

  it("makes the small try on a new connection when the batch lost its own half way", async () => {
    await many(12);
    await pool.query(`CREATE OR REPLACE FUNCTION hang_up() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF (SELECT count(*) FROM gone) > 5 THEN PERFORM pg_terminate_backend(pg_backend_pid()), pg_sleep(5); END IF;
      RETURN NULL; END $$;
      CREATE TRIGGER zz_fail AFTER DELETE ON files REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION hang_up()`);
    const { words, codes } = await codesOf();
    expect([words, codes[0], (await left()).length]).toEqual([["file_clean_failed"], "57P01", 7]);
  });

  it("takes in the small try only what is still due then, and passes over a locked file", async () => {
    await line("60 hours");
    await add("held", { removed: "71 hours" });
    await add("go", { removed: "70 hours" });
    await add("undo", { taken: "90 hours" });
    await add("fresh", { taken: "90 hours" });
    await add("ahead-of-line", { removed: "55 hours" });
    await add("unmarked");
    await hold("held");
    // Between the two tries: one takedown is undone, one is made anew.
    const through = batchRefused(async (sql) => {
      if (sql.includes("DELETE FROM files")) await pool.query(
        "UPDATE files SET taken_down_at = CASE id WHEN 'fresh' THEN now() END WHERE id IN ('undo', 'fresh')");
    });
    expect(await run(through)).toEqual(["file_clean_failed"]);
    expect(await left()).toEqual(["ahead-of-line", "fresh", "held", "undo", "unmarked"]);
  });

  it("takes counters older than yesterday, at most 500 a pass, and passes over a locked one", async () => {
    await counters(0, 503);
    const db = await second(`SELECT 1 FROM file_days WHERE day = ${TODAY} - 2 FOR UPDATE`);
    expect(await run()).toEqual([]);
    // Today, yesterday, the locked one and one over the 500.
    expect(await backs()).toHaveLength(4);
    await db.query("COMMIT");
    await run();
    expect(await backs()).toEqual([0, 1]);
  });

  it("keeps the files gone and still says late when the counters fail", async () => {
    await add("due", { removed: "49 hours" });
    await add("late", { removed: "100 hours" });
    await hold("late");
    await counters(2, 2);
    const through = tapped((sql) => { if (sql.includes("DELETE FROM file_days")) throw new Error("statement failed"); });
    expect((await run(through)).sort()).toEqual(["file_clean_failed", "files_clean_late"]);
    expect([await left(), await backs()]).toEqual([["late"], [2]]);
  });
});
