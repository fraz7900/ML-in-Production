import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { createAppPool } from "./app.js";
import { readConfig } from "./config.js";
import { migrate } from "./db.js";

export const skipDbTests = process.env.YAARIAN_DB_TESTS === "0";
const SUITE_LOCK_BLOCKS = 2146;
const ACCOUNTS_PER_BLOCK = 1_000_000;

// The one place that names the test database. A run of its own (an agent, a worktree) sets the variable.
export function testDatabaseName(env: NodeJS.ProcessEnv = process.env): string {
  const name = env.YAARIAN_TEST_DATABASE ?? "yaarian_t009_test";
  // At most 63 characters: PostgreSQL cuts a longer name, and two runs would then meet.
  if (!/^yaarian_[a-z0-9_]{1,55}$/.test(name)) throw new Error("YAARIAN_TEST_DATABASE must be yaarian_ and a to z, 0 to 9 or _");
  // It says that it is a test database, and is never a deployment's (F-T-053-316, F-T-051-211).
  if (!name.endsWith("_test") || /live|prod|staging/.test(name)) {
    throw new Error("YAARIAN_TEST_DATABASE must end in _test and say none of live, prod and staging");
  }
  return name;
}

// Makes the test database (or the one named) if it is missing, and returns the server's URL pointed at it.
export async function testDatabaseUrl(name?: string): Promise<URL> {
  const database = testDatabaseName(name === undefined ? process.env : { YAARIAN_TEST_DATABASE: name });
  const url = new URL(readConfig().DATABASE_URL);
  url.searchParams.delete("options");
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  try {
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database])).rowCount) {
      try {
        await admin.query(`CREATE DATABASE ${database}`);
      } catch (error) {
        if (typeof error !== "object" || !error || !("code" in error) || !["42P04", "23505"].includes(String(error.code))) {
          throw error;
        }
      }
    }
  } finally {
    await admin.end();
  }

  url.pathname = `/${database}`;
  return url;
}

export async function isolatedDatabase() {
  const url = await testDatabaseUrl();
  const schema = newOpaqueId("suite").toLowerCase().replaceAll("-", "_");
  const owner = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  await owner.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set("options", `-c search_path=${schema}`);
  // F-T-019-1927: the suite pool's connections carry the schema as application_name, so a test can watch only its own
  // sessions in pg_stat_activity (which is database-wide). Only this pool: config.DATABASE_URL stays without it,
  // because other pools built from it (pair-lock roles) set their own application_name and a URL value would override it.
  const poolUrl = new URL(url.href);
  poolUrl.searchParams.set("application_name", schema.slice(0, 63));
  const pool = createAppPool(poolUrl.href);
  let leasedBlock: number | undefined;
  async function close() {
    await pool.end();
    try {
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
      if (leasedBlock !== undefined) {
        await owner.query("DELETE FROM public.suite_lock_block WHERE block = $1 AND schema_name = $2", [leasedBlock, schema]);
      }
    } finally {
      await owner.end();
    }
  }
  try {
    await migrate(pool);
    if ((process.env.PLANT ?? "").split(",").includes("slowClear")) {
      await pool.query(`CREATE FUNCTION slow_clear() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(13); RETURN NULL; END'`);
      await pool.query("CREATE TRIGGER slow_clear BEFORE TRUNCATE ON invitations FOR EACH STATEMENT EXECUTE FUNCTION slow_clear()");
    }
    for (const statement of [
      "CREATE SEQUENCE IF NOT EXISTS public.suite_lock_seq_block",
      "CREATE TABLE IF NOT EXISTS public.suite_lock_block (block int PRIMARY KEY, schema_name text NOT NULL)",
    ]) {
      try {
        await pool.query(statement);
      } catch (error) {
        if (typeof error !== "object" || !error || !("code" in error) || !["42P07", "23505"].includes(String(error.code))) {
          throw error;
        }
      }
    }

    // Advisory locks span schemas. Reserve the low block for suites that still use the default identity start.
    for (let attempt = 0; attempt < SUITE_LOCK_BLOCKS; attempt++) {
      const { rows } = await pool.query<{ block: number; owner: string | null; owner_exists: boolean }>(`
        WITH candidate AS (SELECT (nextval('public.suite_lock_seq_block') % ${SUITE_LOCK_BLOCKS} + 1)::int AS block)
        SELECT candidate.block, lease.schema_name AS owner,
          EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = lease.schema_name) AS owner_exists
        FROM candidate LEFT JOIN public.suite_lock_block AS lease USING (block)
      `);
      const { block, owner, owner_exists } = rows[0]!;
      if (owner_exists) continue;

      // Use a fresh snapshot and match the owner we observed so a concurrent winner keeps its lease.
      const claim = owner === null
        ? await pool.query("INSERT INTO public.suite_lock_block (block, schema_name) VALUES ($1, $2) ON CONFLICT (block) DO NOTHING",
          [block, schema])
        : await pool.query(`
          UPDATE public.suite_lock_block SET schema_name = $2 WHERE block = $1 AND schema_name = $3
            AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $3)
        `, [block, schema, owner]);
      if (claim.rowCount === 1) {
        leasedBlock = block;
        break;
      }
    }
    if (leasedBlock === undefined) {
      throw new Error("all suite lock blocks are leased. Lease rows can be held by suite_* schemas left behind by killed runs. " +
        "Drop those schemas after confirming their runs have stopped. Future suites will take over their lease rows automatically.");
    }
    const offset = leasedBlock * ACCOUNTS_PER_BLOCK + 1;
    await pool.query(`ALTER TABLE ${schema}.accounts ALTER COLUMN lock_seq RESTART WITH ${offset} SET MAXVALUE ${offset + ACCOUNTS_PER_BLOCK - 1}`);
  } catch (error) {
    await close();
    throw error;
  }
  return { pool, config: readConfig({ ...process.env, DATABASE_URL: url.href, CALL_RING_TIMEOUT_SECONDS: "2" }),
    redisPrefix: schema, close };
}
