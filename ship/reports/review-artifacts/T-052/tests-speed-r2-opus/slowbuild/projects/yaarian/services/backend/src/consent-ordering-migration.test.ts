// T-030 slice 4 (design #106 section 11 W3): the ordering storage is backfilled from the legacy consent columns and
// every later friendship gets its two owner rows at creation. The legacy columns stay (v1 and v2 still read them).
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "018_consent_ordering.sql";

describe.skipIf(skipDbTests)("consent ordering migration", () => {
  it("backfills one owner row per friendship and account from the legacy columns, with no writers or ops", async () => {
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
      for (const file of (await readdir(directory)).sort().filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name) && name < MIGRATION)) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
          ('acct_a', 'order_a', '2026-12-16', true), ('acct_b', 'order_b', '2026-12-16', true),
          ('acct_c', 'order_c', '2026-12-16', true);
        INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at,
          consent_confirmed_revision_a, consent_confirmed_value_a, consent_generation_a, consent_write_stamp_a,
          consent_confirmed_revision_b, consent_confirmed_value_b, consent_generation_b, consent_write_stamp_b) VALUES
          ('fshp_mutual', 'acct_a', 'acct_b', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', null, 3, 7, 4, 2, 9, 5, 1, 7),
          ('fshp_fresh', 'acct_a', 'acct_c', '2026-12-01T00:00:00Z', null, null, null, null, 0, 0, null, null, 0, 0),
          ('fshp_removed', 'acct_b', 'acct_c', '2026-12-01T00:00:00Z', null, '2026-12-03T00:00:00Z', null, null, 2, 1, 1, 0, 0, 0);
        INSERT INTO consents VALUES ('fshp_mutual', 'acct_a'), ('fshp_mutual', 'acct_b');
      `);

      await migrate(pool);
      await migrate(pool);

      const owners = await pool.query(`
        SELECT friendship_id, account_id, own_version::text, write_stamp::text, confirmed_revision::text,
          confirmed_value, generation::text FROM consent_owners ORDER BY friendship_id, account_id
      `);
      expect(owners.rows).toEqual([
        { friendship_id: "fshp_fresh", account_id: "acct_a", own_version: "0", write_stamp: "0", confirmed_revision: null, confirmed_value: null, generation: "0" },
        { friendship_id: "fshp_fresh", account_id: "acct_c", own_version: "0", write_stamp: "0", confirmed_revision: null, confirmed_value: null, generation: "0" },
        { friendship_id: "fshp_mutual", account_id: "acct_a", own_version: "0", write_stamp: "2", confirmed_revision: "3", confirmed_value: 7, generation: "4" },
        { friendship_id: "fshp_mutual", account_id: "acct_b", own_version: "0", write_stamp: "7", confirmed_revision: "9", confirmed_value: 5, generation: "1" },
        { friendship_id: "fshp_removed", account_id: "acct_b", own_version: "0", write_stamp: "1", confirmed_revision: null, confirmed_value: null, generation: "2" },
        { friendship_id: "fshp_removed", account_id: "acct_c", own_version: "0", write_stamp: "0", confirmed_revision: "1", confirmed_value: 0, generation: "0" },
      ]);
      expect((await pool.query("SELECT count(*)::int AS n FROM consent_writers")).rows[0]).toEqual({ n: 0 });
      expect((await pool.query("SELECT count(*)::int AS n FROM consent_ops")).rows[0]).toEqual({ n: 0 });

      // The legacy columns are untouched.
      const legacy = await pool.query(
        "SELECT consent_generation_a::text, consent_write_stamp_b::text FROM friendships WHERE id = 'fshp_mutual'");
      expect(legacy.rows[0]).toEqual({ consent_generation_a: "4", consent_write_stamp_b: "7" });

      // A friendship created after the migration gets both owner rows without any application code.
      await pool.query(`INSERT INTO friendships (id, account_a, account_b, since) VALUES
        ('fshp_later', 'acct_b', 'acct_c', '2026-12-05T00:00:00Z')`);
      const later = await pool.query(
        "SELECT account_id, own_version::text, generation::text, confirmed_value FROM consent_owners WHERE friendship_id = 'fshp_later' ORDER BY account_id");
      expect(later.rows).toEqual([
        { account_id: "acct_b", own_version: "0", generation: "0", confirmed_value: null },
        { account_id: "acct_c", own_version: "0", generation: "0", confirmed_value: null },
      ]);
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
    // Every migration runs twice over, into two schemas: a few seconds alone, and past the usual 15 s on a busy machine.
  }, 60_000);
});
