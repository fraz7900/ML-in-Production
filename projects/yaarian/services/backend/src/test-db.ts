import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { createAppPool } from "./app.js";
import { readConfig } from "./config.js";
import { migrate } from "./db.js";

export const skipDbTests = process.env.YAARIAN_DB_TESTS === "0";
const TEST_DATABASE = "yaarian_t009_test";

export async function isolatedDatabase() {
  const url = new URL(readConfig().DATABASE_URL);
  url.searchParams.delete("options");
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  try {
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [TEST_DATABASE])).rowCount) {
      try {
        await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
      } catch (error) {
        if (typeof error !== "object" || !error || !("code" in error) || !["42P04", "23505"].includes(String(error.code))) {
          throw error;
        }
      }
    }
  } finally {
    await admin.end();
  }

  url.pathname = `/${TEST_DATABASE}`;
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
  async function close() {
    await pool.end();
    try {
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await owner.end();
    }
  }
  try {
    await migrate(pool);
    // Advisory locks span schemas, so give each suite its own block of account identities.
    try {
      await pool.query("CREATE SEQUENCE IF NOT EXISTS public.suite_lock_seq_block");
    } catch (error) {
      if (typeof error !== "object" || !error || !("code" in error) || !["42P07", "23505"].includes(String(error.code))) {
        throw error;
      }
    }
    const { rows } = await pool.query<{ block: string }>("SELECT nextval('public.suite_lock_seq_block') AS block");
    const offset = (BigInt(rows[0]!.block) % 2000n) * 1_000_000n + 1n;
    await pool.query(`ALTER TABLE ${schema}.accounts ALTER COLUMN lock_seq RESTART WITH ${offset}`);
  } catch (error) {
    await close();
    throw error;
  }
  return { pool, config: readConfig({ ...process.env, DATABASE_URL: url.href, CALL_RING_TIMEOUT_SECONDS: "2" }),
    redisPrefix: schema, close };
}
