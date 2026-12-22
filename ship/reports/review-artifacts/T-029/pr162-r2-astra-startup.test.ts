import { createAppPool } from "./app.js";
// Copy under services/backend/src and run this file alone with Vitest.
import { readdir, readFile } from "node:fs/promises";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("022 serializes with a call POST between the live-call probe and INSERT", async () => {
  const suite = await isolatedDatabase();
  const schema = suite.redisPrefix + "_old";
  const url = new URL(suite.config.DATABASE_URL);
  url.searchParams.set("options", "-c search_path=" + schema);
  const pool = new Pool({ connectionString: url.href });
  const foreground = createAppPool(url.href, 2); const maintenance = createAppPool(url.href, 2);
  const post = await pool.connect();
  try {
    await suite.pool.query("CREATE SCHEMA " + schema);
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    const directory = new URL("../migrations/", import.meta.url);
    for (const file of (await readdir(directory)).sort().filter(f => /^\d{3}_.*\.sql$/.test(f) && f < "022_call_refs.sql")) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    await pool.query(`
      INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
        ('acct_a','ref_a','2026-12-16',true), ('acct_b','ref_b','2026-12-16',true);
      INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_ab','acct_a','acct_b',now());
    `);
    await post.query("BEGIN");
    await post.query(`SELECT * FROM calls WHERE state IN ('ringing','accepted')
      AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) ORDER BY id FOR UPDATE`, ["acct_a","acct_b"]);
    const migrating = migrate(maintenance).then(() => "ok", err => err.code ?? err.message);
    await expect.poll(async () => (await pool.query(`
      SELECT mode FROM pg_locks WHERE relation = 'calls'::regclass AND NOT granted
    `)).rows, { timeout: 15000 }).toContainEqual({mode:"AccessExclusiveLock"});
    const second = migrate(maintenance);
    const read = foreground.query("SELECT id FROM calls");
    await expect.poll(async () => (await pool.query("SELECT mode FROM pg_locks WHERE relation = 'calls'::regclass AND NOT granted")).rows).toContainEqual({mode:"AccessShareLock"});
    await expect.poll(async () => (await pool.query("SELECT mode FROM pg_locks WHERE locktype='advisory' AND objid=786195022 AND NOT granted")).rows).toContainEqual({mode:"ExclusiveLock"});
    const inserted = await post.query(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
      VALUES ('call_new','fshp_ab','acct_a','acct_b',now(),now()+interval '30 seconds') ON CONFLICT DO NOTHING RETURNING *`)
      .then(() => "ok", err => err.code ?? err.message);
    await post.query("COMMIT");
    await second; expect((await read).rows).toEqual([{id:"call_new"}]);
    expect({ inserted, migrated: await migrating }).toEqual({ inserted:"ok", migrated:"ok" });
    expect((await pool.query("SELECT id FROM call_refs")).rows).toEqual([{ id:"call_new" }]);
  } finally {
    await post.query("ROLLBACK");
    post.release();
    await pool.end(); await maintenance.end(); await foreground.end();
    await suite.pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await suite.close();
  }
}, 45000);
