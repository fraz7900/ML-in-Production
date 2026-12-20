import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("consent receipts migration", () => {
  it("preserves every old column and starts old mutual friendships unconfirmed", async () => {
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
      const migration = "012_consent_receipts.sql";
      for (const file of (await readdir(directory)).sort().filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name) && name < migration)) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult, receive_calls, quiet_hours) VALUES
          ('acct_a', 'migration_a', '2026-12-16', true, true, null),
          ('acct_b', 'migration_b', '2026-12-16', true, false, '{"startUtcMinute":1,"endUtcMinute":2}'),
          ('acct_c', 'migration_c', '2026-12-16', true, true, null);
        INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
          ('fshp_mutual', 'acct_a', 'acct_b', clock_timestamp(), clock_timestamp(), null),
          ('fshp_cold', 'acct_a', 'acct_c', clock_timestamp(), null, null),
          ('fshp_removed', 'acct_b', 'acct_c', clock_timestamp(), clock_timestamp(), clock_timestamp());
        INSERT INTO consents VALUES ('fshp_mutual', 'acct_a'), ('fshp_mutual', 'acct_b'), ('fshp_removed', 'acct_c');
      `);
      const accounts = () => pool.query("SELECT * FROM accounts ORDER BY id").then(result => result.rows);
      const friendships = () => pool.query("SELECT * FROM friendships ORDER BY id").then(result => result.rows);
      const consents = () => pool.query("SELECT * FROM consents ORDER BY friendship_id, account_id").then(result => result.rows);
      const [oldAccounts, oldFriendships, oldConsents] = await Promise.all([accounts(), friendships(), consents()]);

      await migrate(pool);
      // An already-applied later no-op migration cannot change the initialization or replay this migration.
      await pool.query("SELECT 1");
      await pool.query("INSERT INTO schema_migrations VALUES ('999_noop.sql')");
      await migrate(pool);

      expect(await accounts()).toEqual(oldAccounts.map(row => expect.objectContaining({ ...row, call_settings_revision: "1" })));
      expect(await friendships()).toEqual(oldFriendships.map(row => expect.objectContaining({
        ...row, consent_confirmed_revision_a: null, consent_confirmed_revision_b: null,
        consent_confirmed_value_a: null, consent_confirmed_value_b: null,
        consent_generation_a: "0", consent_generation_b: "0", consent_write_stamp_a: "0", consent_write_stamp_b: "0",
      })));
      expect(await consents()).toEqual(oldConsents);
      expect((await pool.query("SELECT filename FROM schema_migrations WHERE filename = $1", [migration])).rowCount).toBe(1);
    } finally {
      await pool.end();
      try { await owner.query(`DROP SCHEMA ${schema} CASCADE`); } finally { await owner.end(); await db.close(); }
    }
  }, 15_000);
});
