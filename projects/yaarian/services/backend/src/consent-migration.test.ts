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
        INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult, age_assurance,
          status, interests, languages, receive_calls, quiet_hours, profile_set) VALUES
          ('acct_a', '00000000-0000-4000-8000-000000000001', 'migration_a', '1.2.3', '2026-12-16', true, 'estimated',
            'active', '{music}', '{en,es}', true, null, true),
          ('acct_b', '00000000-0000-4000-8000-000000000002', 'migration_b', '1.2.4', '2026-12-17', true, 'verified',
            'active', '{reading}', '{fr}', false, '{"startUtcMinute":1,"endUtcMinute":2}', true),
          ('acct_c', null, 'migration_c', null, '2026-12-18', false, 'declared',
            'suspended', '{}', '{en}', true, null, false);
        INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
          ('fshp_mutual', 'acct_a', 'acct_b', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', null),
          ('fshp_cold', 'acct_a', 'acct_c', '2026-12-01T00:00:00Z', null, null),
          ('fshp_removed', 'acct_b', 'acct_c', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z');
        INSERT INTO consents VALUES ('fshp_mutual', 'acct_a'), ('fshp_mutual', 'acct_b'), ('fshp_removed', 'acct_c');
      `);

      await migrate(pool);
      await migrate(pool); // Re-run tracked migrations without reserving any future filename.

      const accounts = await pool.query(`
        SELECT id, install_id, install_hash, handle, client_version, terms_version::text, declared_adult, age_assurance,
          status, interests, languages, receive_calls, quiet_hours, profile_set, call_settings_revision
        FROM accounts ORDER BY id
      `);
      // 029 keeps each id only as the SHA-256 of its text.
      expect(accounts.rows).toEqual([
        { id: "acct_a", install_id: null, install_hash: "11e594f481958c10e3015d0bf0447a22f068a8a647f475df15ce2c7ab4b8f3f1", // pragma: allowlist secret
          handle: "migration_a", client_version: "1.2.3", terms_version: "2026-12-16", declared_adult: true,
          age_assurance: "estimated", status: "active", interests: ["music"], languages: ["en", "es"],
          receive_calls: true, quiet_hours: null, profile_set: true, call_settings_revision: "1" },
        { id: "acct_b", install_id: null, install_hash: "e79acd97ac88086665d85a762f43d533a45195b6bac5961a993e6ed362471439", // pragma: allowlist secret
          handle: "migration_b", client_version: "1.2.4", terms_version: "2026-12-17", declared_adult: true,
          age_assurance: "verified", status: "active", interests: ["reading"], languages: ["fr"], receive_calls: false,
          quiet_hours: { startUtcMinute: 1, endUtcMinute: 2 }, profile_set: true, call_settings_revision: "1" },
        { id: "acct_c", install_id: null, install_hash: null, handle: "migration_c", client_version: null, terms_version: "2026-12-18",
          declared_adult: false, age_assurance: "declared", status: "suspended", interests: [], languages: ["en"],
          receive_calls: true, quiet_hours: null, profile_set: false, call_settings_revision: "1" },
      ]);

      const friendships = await pool.query(`
        SELECT id, account_a, account_b, since, warmed_up_at, removed_at,
          consent_confirmed_revision_a, consent_confirmed_revision_b, consent_confirmed_value_a, consent_confirmed_value_b,
          consent_generation_a, consent_generation_b, consent_write_stamp_a, consent_write_stamp_b
        FROM friendships ORDER BY id
      `);
      const unconfirmed = {
        consent_confirmed_revision_a: null, consent_confirmed_revision_b: null,
        consent_confirmed_value_a: null, consent_confirmed_value_b: null,
        consent_generation_a: "0", consent_generation_b: "0", consent_write_stamp_a: "0", consent_write_stamp_b: "0",
      };
      const since = new Date("2026-12-01T00:00:00Z");
      const warmed = new Date("2026-12-02T00:00:00Z");
      expect(friendships.rows).toEqual([
        { id: "fshp_cold", account_a: "acct_a", account_b: "acct_c",
          since, warmed_up_at: null, removed_at: null, ...unconfirmed },
        { id: "fshp_mutual", account_a: "acct_a", account_b: "acct_b",
          since, warmed_up_at: warmed, removed_at: null, ...unconfirmed },
        { id: "fshp_removed", account_a: "acct_b", account_b: "acct_c",
          since, warmed_up_at: warmed, removed_at: new Date("2026-12-03T00:00:00Z"), ...unconfirmed },
      ]);

      const consents = await pool.query("SELECT friendship_id, account_id FROM consents ORDER BY friendship_id, account_id");
      expect(consents.rows).toEqual([
        { friendship_id: "fshp_mutual", account_id: "acct_a" },
        { friendship_id: "fshp_mutual", account_id: "acct_b" },
        { friendship_id: "fshp_removed", account_id: "acct_c" },
      ]);
      expect((await pool.query("SELECT filename FROM schema_migrations WHERE filename = $1", [migration])).rowCount).toBe(1);
    } finally {
      await pool.end();
      try { await owner.query(`DROP SCHEMA ${schema} CASCADE`); } finally { await owner.end(); await db.close(); }
    }
  }, 40_000); // Runs every migration into a new schema; nothing here measures time.
});
