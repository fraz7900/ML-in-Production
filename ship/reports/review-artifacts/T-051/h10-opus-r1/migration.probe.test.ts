// Fresh Opus, round 1 of T-051 H10: migration 036 on a filled schema of my own, beside an older server's open transactions.
// `copies/migrations-035/` is the folder of the older server: every file but 036.
import { randomUUID } from "node:crypto";

import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { readConfig } from "@src/config.js";
import { migrate } from "@src/db.js";

const SCHEMA = "t051opus_migration_036";
const OLDER = new URL("copies/migrations-035/", import.meta.url);
let owner: Pool;
let pool: Pool;
beforeAll(async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.searchParams.delete("options");
  url.pathname = "/yaarian_t009_test";
  owner = new Pool({ connectionString: url.href });
  await owner.query(`CREATE SCHEMA ${SCHEMA}`);
  url.searchParams.set("options", `-c search_path=${SCHEMA}`);
  pool = new Pool({ connectionString: url.href });
});
afterAll(async () => {
  await pool?.end();
  await owner?.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await owner?.end();
});

const files = async () => (await pool.query<{ filename: string }>("SELECT filename FROM schema_migrations ORDER BY 1")).rows.map((row) => row.filename);

it("runs beside open transactions of the older server, twice at once, and the older server starts again", async () => {
  await migrate(pool, OLDER);
  expect((await files()).at(-1)).toBe("035_account_status_detail.sql");
  await pool.query(`INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult)
    SELECT 'acct_' || g, encode(sha256(convert_to(g::text, 'UTF8')), 'hex'), 'm_' || g, '1.0.0', '2026-12-16', true FROM generate_series(1, 20000) g`);
  const older = await pool.connect();
  await older.query("BEGIN");
  await older.query("INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult) VALUES ($1, $2, 'm_open', '1.0.0', '2026-12-16', true)",
    [`acct_${randomUUID()}`, "a".repeat(64)]);
  await older.query("LOCK TABLE sessions IN ROW EXCLUSIVE MODE");
  const started = Date.now();
  await Promise.all([migrate(pool), migrate(pool)]);
  console.log(`SEEN migration beside an open transaction: ${Date.now() - started} ms; last ${(await files()).at(-1)}`);
  await older.query("COMMIT");
  older.release();
  const before = await files();
  await migrate(pool, OLDER);
  expect(await files()).toEqual(before);
  await migrate(pool);
  expect(await files()).toEqual(before);
  expect(before.filter((file) => file.startsWith("036"))).toEqual(["036_invitations.sql"]);
  expect((await pool.query("SELECT count(*)::int AS n FROM accounts")).rows[0].n).toBe(20_001);
}, 120_000);
