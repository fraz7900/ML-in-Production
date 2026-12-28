// PR #162 Opus round 1, F-T-029-2321 (MINOR, test gap). Place in projects/yaarian/services/backend/src/ and run
//   ../../node_modules/.bin/vitest run src/pr162-opus-2321-backfill-concurrent.test.ts
// The PR body claims "the migration locks calls in SHARE mode, so no concurrent insert is missed", but no committed test can fail
// if `LOCK TABLE calls IN SHARE MODE;` is deleted from 022_call_refs.sql (call-refs-migration.test.ts stays 2/2 green).
// This test PASSES at head 7385e5f and FAILS with that line removed: a call inserted by a transaction that is open while the
// migration runs, and committed after it started, must end up in call_refs.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "022_call_refs.sql";

it.skipIf(skipDbTests)("a call inserted concurrently with migration 022 is in call_refs after both commit", async () => {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const owner = new Pool({ connectionString: url.href });
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  const writer = await pool.connect();
  try {
    await owner.query(`CREATE SCHEMA ${schema}`);
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).sort().filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name));
    for (const file of files.filter((name) => name < MIGRATION)) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    await pool.query(`
      INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
        ('acct_a', 'ref_a', '2026-12-16', true), ('acct_b', 'ref_b', '2026-12-16', true);
      INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_ab', 'acct_a', 'acct_b', '2026-12-01T00:00:00Z');`);

    // An application transaction has inserted a call and not yet committed when the migration starts.
    await writer.query("BEGIN");
    await writer.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
      ('call_inflight', 'fshp_ab', 'acct_a', 'acct_b', 'ringing', '2026-12-03T00:00:00Z', '2026-12-03T00:01:00Z')`);
    const migrating = migrate(pool);
    // Let the migration reach its first wait on calls (LOCK TABLE at head; CREATE TRIGGER without it, after the backfill).
    const deadline = Date.now() + 10_000;
    for (;;) {
      const waiting = await owner.query(
        "SELECT 1 FROM pg_locks l JOIN pg_class c ON c.oid = l.relation JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT l.granted AND c.relname = 'calls' AND n.nspname = $1",
        [schema]);
      if (waiting.rowCount) break;
      if (Date.now() > deadline) throw new Error("the migration never waited on calls");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await writer.query("COMMIT");
    await migrating;

    const refs = await pool.query<{ id: string }>("SELECT id FROM call_refs ORDER BY id");
    expect(refs.rows.map((row) => row.id)).toEqual(["call_inflight"]);
  } finally {
    writer.release();
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
    await db.close();
  }
}, 40_000);
