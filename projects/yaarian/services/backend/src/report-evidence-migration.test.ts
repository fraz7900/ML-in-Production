// T-036 acceptance test 5: the migration fills the evidence of existing reports from their message, preserved ones too, and
// changes nothing else on them (so their retention is what it was).
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "025_report_evidence.sql";

describe.skipIf(skipDbTests)("report evidence migration", () => {
  it("fills existing and preserved reports from their message and leaves the rest of each row alone", async () => {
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
      expect(files, "the migration must exist under a name the loader accepts").toContain(MIGRATION);
      for (const file of files.filter((name) => name < MIGRATION)) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      // rpt_due is preserved with its retain_until exactly at the 8760-hour floor.
      await pool.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
          ('acct_a', 'ev_a', '2026-12-16', true), ('acct_b', 'ev_b', '2026-12-16', true);
        INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_ab', 'acct_a', 'acct_b', '2026-12-01T00:00:00Z');
        INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES
          ('msg_one', 'fshp_ab', 'acct_b', 'پہلا پیغام 😡', '2026-12-02T03:04:05.123456Z'),
          ('msg_two', 'fshp_ab', 'acct_b', 'second message', '2026-12-03T00:00:00Z'),
          ('msg_unreported', 'fshp_ab', 'acct_b', 'nobody reported this', '2026-12-04T00:00:00Z');
        INSERT INTO reports (id, reporter, target, context, category, text, message_id, created_at, preserved, preserved_at, retain_until) VALUES
          ('rpt_plain', 'acct_a', 'acct_b', 'chat', 'other', 'note', 'msg_one', '2026-12-05T00:00:00Z', false, NULL, '2027-01-04T00:00:00Z'),
          ('rpt_kept', 'acct_a', 'acct_b', 'chat', 'other', NULL, 'msg_two', '2026-12-05T00:00:00Z', true, '2026-12-06T00:00:00Z', '2028-12-06T00:00:00Z'),
          ('rpt_due', 'acct_a', 'acct_b', 'chat', 'other', NULL, 'msg_one', '2025-01-01T00:00:00Z', true, '2025-01-02T00:00:00Z', '2026-01-02T00:00:00Z'),
          ('rpt_profile', 'acct_a', 'acct_b', 'profile', 'other', NULL, NULL, '2026-12-05T00:00:00Z', false, NULL, '2027-01-04T00:00:00Z');
      `);
      const rows = async () => (await pool.query<{ row: Record<string, unknown> }>(
        "SELECT to_jsonb(r) - 'evidence_text' - 'evidence_sent_at' AS row FROM reports r ORDER BY id")).rows;
      const before = await rows();

      await migrate(pool);
      await migrate(pool);

      // 037 adds report results, 040 the kept bio, and 043 call facts. These old chat and profile reports have none.
      const added = { opened_at: null, closed_at: null, closed_by: null, outcome: null, note: null, bio: null,
        call_kind: null, call_at: null, call_answered: null, call_caller: null };
      expect(await rows()).toEqual(before.map(({ row }) => ({ row: { ...row, ...added } })));
      const filled = await pool.query(`
        SELECT r.id, r.evidence_text AS text, r.evidence_sent_at = m.sent_at AS same_time, r.evidence_sent_at IS NULL AS no_time
        FROM reports r LEFT JOIN messages m ON m.id = r.message_id ORDER BY r.id`);
      expect(filled.rows).toEqual([
        { id: "rpt_due", text: "پہلا پیغام 😡", same_time: true, no_time: false },
        { id: "rpt_kept", text: "second message", same_time: true, no_time: false },
        { id: "rpt_plain", text: "پہلا پیغام 😡", same_time: true, no_time: false },
        { id: "rpt_profile", text: null, same_time: null, no_time: true },
      ]);
      // The check is in force on the migrated database.
      await expect(pool.query("UPDATE reports SET evidence_text = 'half' WHERE id = 'rpt_profile'"))
        .rejects.toMatchObject({ code: "23514", constraint: "reports_evidence_check" });
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
  }, 40_000);
});
