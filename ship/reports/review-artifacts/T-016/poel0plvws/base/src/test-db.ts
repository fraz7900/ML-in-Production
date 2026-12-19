import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { readConfig } from "./config.js";
import { migrate } from "./db.js";

export const skipDbTests = process.env.YAARIAN_DB_TESTS === "0";
const TEST_DATABASE = "yaarian_r2_poel0plvws";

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
  const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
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
  } catch (error) {
    await close();
    throw error;
  }
  return { pool, config: readConfig({ ...process.env, DATABASE_URL: url.href, CALL_RING_TIMEOUT_SECONDS: "2" }),
    redisPrefix: schema, close };
}
