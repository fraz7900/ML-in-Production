// T-056 A2: the database itself refuses every change of a stored file. Only these tests open a kind, in their own schema.
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../../test-db.js";

type Statements = readonly string[];
const BYTES_STAY = /^P0001 bytes go only with their file/, FILE_STAYS = /^P0001 a file cannot be changed/;
const NO_CHANGE = /^P0001 stored bytes cannot be changed/, NO_BYTES = /^P0001 a file needs its bytes/;
const bytesOf = (id: string, hex = "616161") => `INSERT INTO file_bytes VALUES ('${id}', '\\x${hex}')`;
const fileOf = (id: string, size = 3, removed = "NULL", key = `key-${id}`) => `INSERT INTO files
  (id, owner_id, kind, upload_key, digest, size, removed_at) VALUES ('${id}', 'a', 'trial', '${key}', 'digest', ${size}, ${removed})`;
const copyOf = (id: string, size = 3) => `INSERT INTO report_copies VALUES ('${id}', 'trial', ${size}, '\\x616161')`;
const mark = (marks: string) => `UPDATE files SET ${marks} WHERE id = 'f'`;
const DROP_FILE = "DELETE FROM files WHERE id = 'f'", DROP_BYTES = "DELETE FROM file_bytes WHERE file_id = 'f'";
const STATES = [["no mark", ""], ["removed", "removed_at = now()"], ["replaced", "replaced_at = now()"],
  ["taken down", "taken_down_at = now()"], ["all three marks", "removed_at = now(), replaced_at = now(), taken_down_at = now()"]] as const;
const MUTATIONS: readonly (readonly [string, Statements, RegExp])[] = [
  ["delete the bytes", [DROP_BYTES], BYTES_STAY],
  ["delete, insert other content", [DROP_BYTES, bytesOf("f", "626262")], BYTES_STAY],
  ["delete, insert the same content", [DROP_BYTES, bytesOf("f")], BYTES_STAY],
  ["insert a second time", [bytesOf("f", "626262")], /^23505 /],
  ["upsert other content", [`${bytesOf("f", "626262")} ON CONFLICT (file_id) DO UPDATE SET bytes = EXCLUDED.bytes`], NO_CHANGE],
  ["change the bytes", ["UPDATE file_bytes SET bytes = '\\x626262' WHERE file_id = 'f'"], NO_CHANGE],
  ["give the bytes to another file", ["UPDATE file_bytes SET file_id = 'g' WHERE file_id = 'f'"], NO_CHANGE],
  ["empty all bytes", ["TRUNCATE file_bytes"], BYTES_STAY],
  ["empty all files", ["TRUNCATE files CASCADE"], BYTES_STAY],
  ["change the size", [mark("size = 4")], FILE_STAYS],
  ["change the owner", [mark("owner_id = 'b'")], FILE_STAYS],
  ["change the key", [mark("upload_key = 'other'")], FILE_STAYS],
  ["change the id", [mark("id = 'g'")], FILE_STAYS],
  ["change the kind", [mark("kind = 'trial2'")], FILE_STAYS],
  ["change the digest", [mark("digest = 'other'")], FILE_STAYS],
  ["change the time", [mark("made_at = now()")], FILE_STAYS],
  ["change a mark and the size together", [mark("taken_down_at = now(), size = 4")], FILE_STAYS],
  ["change a column nobody opened", [mark("unopened = 'x'")], FILE_STAYS],
];

describe.skipIf(skipDbTests)("T-056 A2: the ground of the file store", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      VALUES ('a', 'a', '2026-12-16', true), ('b', 'b', '2026-12-16', true)`);
  }, 40_000);
  afterAll(async () => { await suite?.close(); });
  // Each case starts with no rows, also after one that failed half way (F-T-056-191).
  afterEach(async () => { await suite.pool.query("DELETE FROM files; DELETE FROM report_copies; DELETE FROM file_days"); });

  // All statements in one transaction with COMMIT, as a caller would. The answer is "ok" or the reason of the refusal.
  async function attempt(...statements: string[]): Promise<string> {
    return attemptOn(await suite.pool.connect(), statements);
  }
  // The same on a connection of the caller's choice, which is released at the end.
  async function attemptOn(db: PoolClient, statements: string[]): Promise<string> {
    try {
      await db.query("BEGIN");
      for (const statement of statements) await db.query(statement);
      await db.query("COMMIT");
      return "ok";
    } catch (error) {
      await db.query("ROLLBACK");
      return `${(error as { code: string }).code} ${(error as Error).message}`;
    } finally {
      db.release();
    }
  }
  const stored = async () => (await suite.pool.query(
    "SELECT f.*, encode(b.bytes, 'hex') AS hex FROM files f LEFT JOIN file_bytes b ON b.file_id = f.id")).rows;
  const byteRows = async () => (await suite.pool.query("SELECT encode(bytes, 'hex') AS hex FROM file_bytes")).rows;

  it("allows no kind as migrated", async () => {
    expect(await attempt(bytesOf("x"), fileOf("x"))).toMatch(/^23514 .*files_kind/);
    expect(await attempt("INSERT INTO file_days VALUES ('a', 'trial', current_date, 1)")).toMatch(/^23514 .*file_days_kind/);
    expect(await attempt(copyOf("x"))).toMatch(/^23514 .*report_copies_kind/);
  });

  describe("with a kind opened in this schema", () => {
    beforeAll(async () => {
      for (const [table, name] of [["files", "files_kind"], ["file_days", "file_days_kind"], ["report_copies", "report_copies_kind"]]) {
        await suite.pool.query(`ALTER TABLE ${table} DROP CONSTRAINT ${name};
          ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK (kind IN ('trial', 'trial2'))`);
      }
      await suite.pool.query("ALTER TABLE files ADD COLUMN unopened text");
    });

    it("writes a file whole or not at all", async () => {
      expect(await attempt(bytesOf("w1"), fileOf("w1"))).toBe("ok");
      expect(await attempt(fileOf("w2"), bytesOf("w2"))).toBe("ok");
      expect(await attempt(bytesOf("w3"), fileOf("w3"), "DELETE FROM files WHERE id = 'w3'")).toBe("ok");
      for (const removed of ["NULL", "now()"]) {
        expect(await attempt(fileOf("w4", 3, removed))).toMatch(NO_BYTES);
        expect(await attempt(bytesOf("w4"), fileOf("w4", 4, removed))).toMatch(NO_BYTES);
      }
      expect(await attempt(bytesOf("w4"))).toMatch(/^23503 /);
      expect(await attempt(bytesOf("w4", ""), fileOf("w4", 0))).toMatch(/^23514 .*files_size_check/);
      expect(await attempt(fileOf("w4", 409_601))).toMatch(/^23514 .*files_size_check/);
      expect(await attempt(bytesOf("w4"), fileOf("w4", 3, "NULL", "key-w1"))).toMatch(/^23505 .*files_one_per_key/);
      expect(await attempt("DELETE FROM files")).toBe("ok");
    });

    it("takes the largest size and not one byte more, no count of 0, and one key once for each kind", async () => {
      const content = (size: number) => `decode(repeat('61', ${size}), 'hex')`;
      const big = (size: number) => [`INSERT INTO file_bytes VALUES ('big', ${content(size)})`, fileOf("big", size)];
      const bigCopy = (size: number) => `INSERT INTO report_copies VALUES ('big', 'trial', ${size}, ${content(size)})`;
      expect(await attempt(...big(409_600))).toBe("ok");
      expect(await attempt("DELETE FROM files", ...big(409_601))).toMatch(/^23514 .*files_size_check/);
      expect(await attempt(bigCopy(409_600))).toBe("ok");
      expect(await attempt("DELETE FROM report_copies", bigCopy(409_601))).toMatch(/^23514 .*report_copies_size_check/);
      expect(await attempt("INSERT INTO file_days VALUES ('a', 'trial', current_date, 0)")).toMatch(/^23514 .*file_days_n_check/);
      expect(await attempt(bytesOf("k1"), fileOf("k1", 3, "NULL", "same"), bytesOf("k2"),
        fileOf("k2", 3, "NULL", "same").replace("'trial'", "'trial2'"))).toBe("ok");
    });

    it.each(STATES)("refuses every change of a file with %s, and takes the bytes along when it goes", async (_state, marks) => {
      expect(await attempt(bytesOf("f"), fileOf("f"), ...marks ? [mark(marks)] : [])).toBe("ok");
      const before = await stored();
      for (const [what, statements, reason] of MUTATIONS) {
        expect(await attempt(...statements), what).toMatch(reason);
        expect(await stored(), what).toEqual(before);
      }
      expect(await attempt(DROP_FILE)).toBe("ok");
      expect(await byteRows()).toEqual([]);
    });

    it.each(["COMMIT", "ROLLBACK"])("leaves no half file when new bytes meet a deletion that ends in %s", async (end) => {
      expect(await attempt(bytesOf("f"), fileOf("f"))).toBe("ok");
      const first = await suite.pool.connect();
      try {
        await first.query("BEGIN");
        await first.query(DROP_FILE);
        const { rows: [holder] } = await first.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
        const other = await suite.pool.connect();
        // Until `attemptOn` has it, a failure here has to let it go (F-T-056-330).
        const { rows: [waiter] } = await other.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
          .catch((error: unknown) => { other.release(); throw error; });
        const second = attemptOn(other, [DROP_BYTES, bytesOf("f", "626262")]);
        // The second has really met the first: that very connection waits for it (F-T-056-173, 264).
        await expect.poll(async () => (await suite.pool.query<{ waits: boolean }>(
          "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS waits", [holder!.pid, waiter!.pid])).rows[0]!.waits,
        { timeout: 10_000 }).toBe(true);
        await first.query(end);
        expect(await second).toMatch(end === "COMMIT" ? /^23503 / : BYTES_STAY);
        expect(await byteRows()).toEqual(end === "COMMIT" ? [] : [{ hex: "616161" }]);
      } finally {
        // Nothing to undo after the end above; after a failure it frees the rows for the next case.
        await first.query("ROLLBACK");
        first.release();
      }
    });

    it("lets staff empty their mark, and nobody a mark of the person", async () => {
      expect(await attempt(bytesOf("f"), fileOf("f"))).toBe("ok");
      expect(await attempt(mark("taken_down_at = now()"))).toBe("ok");
      expect(await attempt(mark("taken_down_at = NULL"))).toBe("ok");
      for (const own of ["removed_at", "replaced_at"]) {
        expect(await attempt(mark(`${own} = now()`))).toBe("ok");
        expect(await attempt(mark(`${own} = NULL`))).toMatch(/^P0001 this mark is final/);
        expect(await attempt(mark(`${own} = now() + interval '1 day'`))).toMatch(/^P0001 this mark is final/);
      }
      expect(await attempt(DROP_FILE)).toBe("ok");
    });

    it("keeps the report's copy unchanged when its file goes", async () => {
      expect(await attempt(bytesOf("f"), fileOf("f"), copyOf("f"))).toBe("ok");
      expect(await attempt(copyOf("g", 4))).toMatch(/^23514 .*report_copies_size/);
      for (const change of ["bytes = '\\x626262'", "size = 4", "kind = 'trial2'", "file_id = 'g'"]) {
        expect(await attempt(`UPDATE report_copies SET ${change}`), change).toMatch(NO_CHANGE);
      }
      expect(await attempt(DROP_FILE)).toBe("ok");
      expect((await suite.pool.query("SELECT file_id FROM report_copies")).rows).toEqual([{ file_id: "f" }]);
      expect(await attempt("DELETE FROM report_copies")).toBe("ok");
    });
  });
});
