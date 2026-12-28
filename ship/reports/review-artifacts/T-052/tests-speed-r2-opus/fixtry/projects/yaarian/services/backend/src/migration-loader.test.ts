// T-038: migrate() refuses bad file names before it touches the database, and applies one file per transaction.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// The worktree's git-ignored data/ folder.
const SCRATCH = new URL("../../../../../data/t038/", import.meta.url);
const REAL_MIGRATIONS = new URL("../migrations/", import.meta.url);
const TIMEOUT_MS = 40_000;

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

async function folder(files: Record<string, string>): Promise<URL> {
  await mkdir(SCRATCH, { recursive: true });
  const path = await mkdtemp(fileURLToPath(new URL("case-", SCRATCH)));
  cleanups.push(() => rm(path, { recursive: true, force: true }));
  const url = pathToFileURL(`${path}/`);
  await Promise.all(Object.entries(files).map(([name, sql]) => writeFile(new URL(name, url), sql)));
  return url;
}

// An empty schema and a way to open more "servers" on it. Each pool's application_name is the schema.
async function emptyDatabase() {
  const suite = await isolatedDatabase();
  cleanups.push(() => suite.close());
  const url = new URL(suite.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  cleanups.push(() => owner.end());
  await owner.query(`CREATE SCHEMA ${schema}`);
  cleanups.push(() => owner.query(`DROP SCHEMA ${schema} CASCADE`));
  const server = () => {
    const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}`, application_name: schema });
    cleanups.push(() => pool.end());
    return pool;
  };
  return { owner, schema, server, pool: server() };
}

const tables = async (pool: Pool) => (await pool.query<{ name: string }>(
  "SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename")).rows.map((row) => row.name);
const applied = async (pool: Pool) => (await pool.query<{ filename: string }>(
  "SELECT filename FROM schema_migrations ORDER BY filename")).rows.map((row) => row.filename);

const CATALOG = [
  `SELECT c.relname, c.relkind, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, a.attidentity,
     pg_get_expr(d.adbin, d.adrelid) AS default
   FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
   LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
   WHERE c.relnamespace = current_schema()::regnamespace ORDER BY c.relname, a.attnum`,
  `SELECT conname, conrelid::regclass::text AS table, pg_get_constraintdef(oid) AS definition, condeferrable, convalidated
   FROM pg_constraint WHERE connamespace = current_schema()::regnamespace ORDER BY 2, 1`,
  `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname`,
  `SELECT t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
   WHERE c.relnamespace = current_schema()::regnamespace AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`,
  `SELECT proname, pg_get_functiondef(oid) AS definition FROM pg_proc
   WHERE pronamespace = current_schema()::regnamespace ORDER BY proname, definition`,
  `SELECT sequencename, data_type::text, start_value, min_value, max_value, increment_by, cycle FROM pg_sequences
   WHERE schemaname = current_schema() ORDER BY sequencename`,
  `SELECT typname, typtype FROM pg_type WHERE typnamespace = current_schema()::regnamespace ORDER BY typname`,
  "SELECT filename FROM schema_migrations ORDER BY filename",
];

async function catalog(pool: Pool, schema: string): Promise<unknown[]> {
  const rows = [];
  for (const query of CATALOG) rows.push((await pool.query(query)).rows);
  return JSON.parse(JSON.stringify(rows).replaceAll(schema, "S")) as unknown[];
}

describe.skipIf(skipDbTests)("migration loader (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  it.each(["025_v2_thing.sql", "25_x.sql", "026_Upper.sql", "notes.txt", ".DS_Store", ".027_hidden.sql"])(
    "refuses %s by name and applies nothing", async (bad) => {
      const { pool } = await emptyDatabase();
      const directory = await folder({ "001_first.sql": "CREATE TABLE first (n int);", [bad]: "CREATE TABLE bad (n int);" });

      await expect(migrate(pool, directory)).rejects.toThrow(bad);
      expect(await tables(pool)).toEqual([]);
    }, TIMEOUT_MS);

  it("refuses two files with one number, naming both, and applies nothing", async () => {
    const { pool } = await emptyDatabase();
    const directory = await folder({
      "001_first.sql": "CREATE TABLE first (n int);", "002_left.sql": "SELECT 1;", "002_right.sql": "SELECT 1;",
    });

    await expect(migrate(pool, directory)).rejects.toThrow(/002_left\.sql.*002_right\.sql/);
    expect(await tables(pool)).toEqual([]);
  }, TIMEOUT_MS);

  it("accepts a gap in the numbers and the real folder", async () => {
    const gap = await emptyDatabase();
    await migrate(gap.pool, await folder({ "001_first.sql": "SELECT 1;", "003_third.sql": "SELECT 1;" }));
    expect(await applied(gap.pool)).toEqual(["001_first.sql", "003_third.sql"]);

    const real = await emptyDatabase();
    await migrate(real.pool);
    expect(await applied(real.pool)).toEqual((await readdir(REAL_MIGRATIONS)).sort());
  }, TIMEOUT_MS);

  it("keeps the files before a failure, rolls the failing one back whole, and continues from it on the next run", async () => {
    const { pool } = await emptyDatabase();
    const directory = await folder({
      "001_first.sql": "CREATE TABLE first (n int);",
      "002_second.sql": "CREATE TABLE second (n int); SELECT 1 / 0;",
      "003_third.sql": "CREATE TABLE third (n int);",
    });

    await expect(migrate(pool, directory)).rejects.toMatchObject({ code: "22012" });
    expect(await tables(pool)).toEqual(["first", "schema_migrations"]);
    expect(await applied(pool)).toEqual(["001_first.sql"]);

    await writeFile(new URL("002_second.sql", directory), "CREATE TABLE second (n int);");
    await migrate(pool, directory);
    expect(await tables(pool)).toEqual(["first", "schema_migrations", "second", "third"]);
    expect(await applied(pool)).toEqual(["001_first.sql", "002_second.sql", "003_third.sql"]);
  }, TIMEOUT_MS);

  it("applies every file exactly once when two servers start together on an empty database", async () => {
    const { pool, server } = await emptyDatabase();
    const other = server();

    // No statement of the real migrations is repeatable, so a second application would reject.
    await Promise.all([migrate(pool), migrate(other)]);
    expect(await applied(pool)).toEqual((await readdir(REAL_MIGRATIONS)).sort());
  }, TIMEOUT_MS);

  it("releases the first file's table lock while the second file runs", async () => {
    const { owner, schema, pool, server } = await emptyDatabase();
    const writer = server();
    await writer.query("CREATE TABLE held (n int)");
    const gate = await owner.connect();
    cleanups.push(async () => gate.release(true));
    await gate.query("SELECT pg_advisory_lock(hashtext($1))", [schema]);
    const directory = await folder({
      "001_first.sql": "LOCK TABLE held IN ACCESS EXCLUSIVE MODE;",
      "002_second.sql": `SELECT pg_advisory_xact_lock(hashtext('${schema}')); -- t038-gate`,
    });

    const migrating = migrate(pool, directory).then(() => "ok", (error: unknown) => error);
    await expect.poll(async () => (await owner.query(
      "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event = 'advisory' AND query LIKE '%t038-gate%'",
      [schema])).rowCount, { timeout: 15_000 }).toBe(1);
    const client = await writer.connect();
    try {
      await client.query("SET lock_timeout = '2s'");
      await expect(client.query("INSERT INTO held VALUES (1)")).resolves.toMatchObject({ rowCount: 1 });
      expect(await applied(writer)).toEqual(["001_first.sql"]);
    } finally {
      client.release(true);
      await gate.query("SELECT pg_advisory_unlock(hashtext($1))", [schema]);
      expect(await migrating).toBe("ok");
    }
  }, TIMEOUT_MS);

  it("gives every file the 60 second statement limit", async () => {
    const { pool } = await emptyDatabase();
    const record = "INSERT INTO seen VALUES (current_setting('statement_timeout'));";

    await migrate(pool, await folder({ "001_first.sql": `CREATE TABLE seen (v text); ${record}`, "002_second.sql": record }));
    expect((await pool.query("SELECT v FROM seen")).rows).toEqual([{ v: "1min" }, { v: "1min" }]);
  }, TIMEOUT_MS);

  it("reaches the same catalog as one transaction over all files", async () => {
    const together = await emptyDatabase();
    const client = await together.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      for (const file of (await readdir(REAL_MIGRATIONS)).sort()) {
        await client.query(await readFile(new URL(file, REAL_MIGRATIONS), "utf8"));
        await client.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await client.query("COMMIT");
    } finally {
      client.release(true);
    }
    const oneByOne = await emptyDatabase();
    await migrate(oneByOne.pool);

    const expected = await catalog(together.pool, together.schema);
    expect(expected.every((rows) => Array.isArray(rows))).toBe(true);
    expect((expected[0] as unknown[]).length).toBeGreaterThan(50);
    expect(await catalog(oneByOne.pool, oneByOne.schema)).toEqual(expected);
  }, TIMEOUT_MS);
});
