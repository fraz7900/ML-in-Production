// T-053 K1: migration 037 on a filled table changes no row, and the whole schema can still be dropped with a log in it.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "../db.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

describe.skipIf(skipDbTests)("report results migration", () => {
  it("leaves every stored report as it was, preserved ones too", async () => {
    const db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const owner = new Pool({ connectionString: url.href });
    const schema = `migration_${randomUUID().replaceAll("-", "")}`;
    const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
    try {
      await owner.query(`CREATE SCHEMA ${schema}`);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      const directory = new URL("../../migrations/", import.meta.url);
      for (const file of (await readdir(directory)).sort().filter((name) => name < "037")) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
          ('acct_a', 'k1_a', '2026-12-16', true), ('acct_b', 'k1_b', '2026-12-16', true);
        INSERT INTO reports (id, reporter, target, context, category, created_at, preserved, preserved_at, retain_until) VALUES
          ('rpt_plain', 'acct_a', 'acct_b', 'profile', 'other', '2026-12-05T00:00:00Z', false, NULL, '2027-01-04T00:00:00Z'),
          ('rpt_kept', 'acct_a', 'acct_b', 'profile', 'other', '2025-01-01T00:00:00Z', true, '2025-01-02T00:00:00Z', '2026-01-02T00:00:00Z')`);
      const rows = async () => (await pool.query(`SELECT to_jsonb(r) - ARRAY['opened_at','closed_at','closed_by','outcome','note','bio'] AS row,
        num_nonnulls(to_jsonb(r)->>'opened_at', to_jsonb(r)->>'closed_at', to_jsonb(r)->>'closed_by', to_jsonb(r)->>'outcome',
        to_jsonb(r)->>'note', to_jsonb(r)->>'bio') AS filled FROM reports r ORDER BY id`)).rows;
      const before = await rows();

      await migrate(pool);

      const emptyCallFacts = { call_kind: null, call_at: null, call_answered: null, call_caller: null };
      expect(await rows()).toEqual(before.map(({ row, filled }) => ({ row: { ...row, ...emptyCallFacts }, filled })));
      await pool.query("INSERT INTO staff_log (staff, action) VALUES ('s1', 'list')");
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
  }, 40_000);
});
