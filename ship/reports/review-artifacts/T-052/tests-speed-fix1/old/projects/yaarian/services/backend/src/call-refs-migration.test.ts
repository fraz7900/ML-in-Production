// T-029 S5a (design #115 section 5 item 6, round-2 note "Report FK (C5, 104)"): `call_refs(id)` is an immutable table written with
// every call and never row-locked. The migration backfills it from `calls`, an AFTER INSERT trigger on `calls` writes it for every
// later call (so calls/** is untouched), and `reports.call_id` references it instead of `calls`.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "022_call_refs.sql";

describe.skipIf(skipDbTests)("call_refs migration", () => {
  it("backfills one row per existing call, writes one per later call, and re-points reports.call_id", async () => {
    const db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const owner = new Pool({ connectionString: url.href });
    const schema = `migration_${randomUUID().replaceAll("-", "")}`;
    const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
    try {
      await owner.query(`CREATE SCHEMA ${schema}`);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      const directory = new URL("../migrations/", import.meta.url);
      const files = (await readdir(directory)).sort().filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name));
      expect(files, "the migration must exist").toContain(MIGRATION);
      for (const file of files.filter((name) => name < MIGRATION)) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      // Before the migration: two calls (one ended, one live), one report on the ended call.
      await pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
          ('acct_a', 'ref_a', '2026-12-16', true), ('acct_b', 'ref_b', '2026-12-16', true);
        INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_ab', 'acct_a', 'acct_b', '2026-12-01T00:00:00Z');
        INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
          ('call_old', 'fshp_ab', 'acct_a', 'acct_b', 'ended', '2026-12-02T00:00:00Z', '2026-12-02T00:01:00Z'),
          ('call_live', 'fshp_ab', 'acct_b', 'acct_a', 'ringing', '2026-12-03T00:00:00Z', '2026-12-03T00:01:00Z');
        INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
          VALUES ('rpt_old', 'acct_a', 'acct_b', 'call', 'other', 'call_old', now(), now() + interval '30 days');
      `);

      await migrate(pool);
      await migrate(pool);

      const refs = await pool.query<{ id: string }>("SELECT id FROM call_refs ORDER BY id");
      expect(refs.rows.map((row) => row.id)).toEqual(["call_live", "call_old"]);

      // A call created after the migration is written without any application code, in the same transaction.
      await pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
        ('call_new', 'fshp_ab', 'acct_a', 'acct_b', 'declined', '2026-12-04T00:00:00Z', '2026-12-04T00:01:00Z')`);
      expect((await pool.query("SELECT 1 FROM call_refs WHERE id = 'call_new'")).rowCount).toBe(1);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
          ('call_rolled', 'fshp_ab', 'acct_a', 'acct_b', 'declined', '2026-12-05T00:00:00Z', '2026-12-05T00:01:00Z')`);
        await client.query("ROLLBACK");
      } finally { client.release(); }
      expect((await pool.query("SELECT 1 FROM call_refs WHERE id = 'call_rolled'")).rowCount).toBe(0);

      // reports.call_id now references call_refs, not calls: the existing report survives, an unknown id is refused, and the
      // constraint no longer names calls.
      const target = await pool.query<{ table: string }>(`
        SELECT confrelid::regclass::text AS "table" FROM pg_constraint
        WHERE conrelid = 'reports'::regclass AND contype = 'f' AND conkey = ARRAY(
          SELECT attnum FROM pg_attribute WHERE attrelid = 'reports'::regclass AND attname = 'call_id')`);
      expect(target.rows).toEqual([{ table: "call_refs" }]);
      await expect(pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
        VALUES ('rpt_bad', 'acct_a', 'acct_b', 'call', 'other', 'call_missing', now(), now() + interval '30 days')`)).rejects.toMatchObject({ code: "23503" });
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
  }, 40_000);

  it("is a plain table of ids with no other column (nothing to update, so nothing to lock)", async () => {
    const db = await isolatedDatabase();
    try {
      const columns = await db.pool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'call_refs' AND table_schema = current_schema() ORDER BY ordinal_position");
      expect(columns.rows.map((row) => row.column_name)).toEqual(["id"]);
    } finally {
      await db.close();
    }
  });
});
