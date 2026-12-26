// T-052 F1: migration 042 (barred_at + trigger, erase_line singleton, chat_erased_at,
// reports.message_id backfill/check/FK drop, indexes, statistics off including accounts_handle).
import { newOpaqueId } from "@yaarian/shared";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate, migrationFiles, one } from "./db.js";
import { skipDbTests, testDatabaseUrl } from "./test-db.js";

const MIGRATIONS_DIR = new URL("../migrations/", import.meta.url);

async function setupThrough041() {
  const url = await testDatabaseUrl();
  const schema = newOpaqueId("suite").toLowerCase().replaceAll("-", "_");
  const owner = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  await owner.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
  const files = (await migrationFiles(MIGRATIONS_DIR)).filter((f) => Number(f.slice(0, 3)) <= 41);
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
  for (const file of files) {
    await pool.query(await readFile(new URL(file, MIGRATIONS_DIR), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
  }
  async function close() {
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
  }
  return { pool, schema, close };
}

async function seedAccount(pool: Pool, id: string, handle: string, status: string) {
  await pool.query(
    `INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
     VALUES ($1, $2, '2026-01-01', true, $3)`,
    [id, handle, status],
  );
}

describe.skipIf(skipDbTests)("migration 042 erase ground", () => {
  it("sets barred_at on existing barred rows, creates singleton line, drops FK after backfill, adds indexes and disables statistics", async () => {
    const db = await setupThrough041();
    try {
      const a = newOpaqueId("acct");
      const b = newOpaqueId("acct");
      const susp = newOpaqueId("acct");
      const banned = newOpaqueId("acct");
      const fr = newOpaqueId("fr");
      const msg = newOpaqueId("msg");
      const rpt = newOpaqueId("rpt");

      await seedAccount(db.pool, a, `alice_${a.slice(-6)}`, "active");
      await seedAccount(db.pool, b, `bob_${b.slice(-6)}`, "active");
      await seedAccount(db.pool, susp, `susp_${susp.slice(-6)}`, "suspended");
      await seedAccount(db.pool, banned, `ban_${banned.slice(-6)}`, "banned");

      const [lo, hi] = [a, b].sort();
      await db.pool.query(
        "INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
        [fr, lo, hi],
      );
      await db.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hello world', '2026-01-02T03:04:05.123456Z')",
        [msg, fr, b],
      );
      // Seed a report referencing message_id without evidence_text/evidence_sent_at
      await db.pool.query(
        `INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
         VALUES ($1, $2, $3, 'chat', 'harassment', $4, now(), now() + interval '30 days')`,
        [rpt, a, b, msg],
      );

      await migrate(db.pool, MIGRATIONS_DIR);

      // Existing barred accounts got barred_at; active accounts stay NULL.
      const accs = await db.pool.query<{ id: string; barred_at: Date | null }>(
        "SELECT id, barred_at FROM accounts WHERE id = ANY($1)",
        [[a, b, susp, banned]],
      );
      const byId = new Map(accs.rows.map((r) => [r.id, r.barred_at]));
      expect(byId.get(a)).toBeNull();
      expect(byId.get(b)).toBeNull();
      expect(byId.get(susp)).toBeInstanceOf(Date);
      expect(byId.get(banned)).toBeInstanceOf(Date);

      // Singleton erase_line starts around now - 48h and refuses a second row.
      const lineRow = await one<{ id: number; diff_sec: number }>(
        db.pool,
        "SELECT id, EXTRACT(EPOCH FROM (statement_timestamp() - interval '48 hours' - line))::float AS diff_sec FROM erase_line",
      );
      expect(lineRow?.id).toBe(1);
      expect(Math.abs(lineRow!.diff_sec)).toBeLessThan(60);
      await expect(
        db.pool.query("INSERT INTO erase_line (id, line) VALUES (2, now())"),
      ).rejects.toThrow();

      // friendships.chat_erased_at exists and is nullable.
      const frRow = await one<{ chat_erased_at: Date | null }>(
        db.pool,
        "SELECT chat_erased_at FROM friendships WHERE id = $1",
        [fr],
      );
      expect(frRow?.chat_erased_at).toBeNull();

      // Report evidence was backfilled with exact microseconds, and FK is gone.
      const rptRow = await one<{ evidence_text: string; evidence_sent_at: string }>(
        db.pool,
        "SELECT evidence_text, evidence_sent_at::text AS evidence_sent_at FROM reports WHERE id = $1",
        [rpt],
      );
      expect(rptRow?.evidence_text).toBe("hello world");
      expect(rptRow?.evidence_sent_at).toContain("03:04:05.123456");

      const fk = await one(
        db.pool,
        `SELECT 1 FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = $1 AND t.relname = 'reports' AND c.contype = 'f' AND c.conname = 'reports_message_id_fkey'`,
        [db.schema],
      );
      expect(fk).toBeUndefined();

      // Message can now be deleted while report keeps its bare message_id and copy.
      await db.pool.query("DELETE FROM messages WHERE id = $1", [msg]);
      const rptAfter = await one<{ message_id: string; evidence_text: string }>(
        db.pool,
        "SELECT message_id, evidence_text FROM reports WHERE id = $1",
        [rpt],
      );
      expect(rptAfter?.message_id).toBe(msg);
      expect(rptAfter?.evidence_text).toBe("hello world");

      // Trigger transitions: active -> suspended sets, suspended -> banned keeps,
      // suspended -> closed keeps, -> active clears, rolled back doesn't stick.
      await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [a]);
      const t1 = (await one<{ t: string }>(db.pool, "SELECT barred_at::text AS t FROM accounts WHERE id = $1", [a]))!.t;
      expect(t1).toBeTruthy();
      await db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [a]);
      const t2 = (await one<{ t: string }>(db.pool, "SELECT barred_at::text AS t FROM accounts WHERE id = $1", [a]))!.t;
      expect(t2).toBe(t1);
      // Direct attempt to clear barred_at while banned must be prevented by trigger.
      await db.pool.query("UPDATE accounts SET barred_at = NULL WHERE id = $1", [a]);
      const t3 = (await one<{ t: string }>(db.pool, "SELECT barred_at::text AS t FROM accounts WHERE id = $1", [a]))!.t;
      expect(t3).toBe(t1);
      // Lift to closed keeps barred_at (line_id required by accounts_closed_check).
      await db.pool.query(
        "UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), line_id = $2, install_id = NULL, install_hash = NULL WHERE id = $1",
        [a, randomUUID()],
      );
      const t4 = (await one<{ t: string }>(db.pool, "SELECT barred_at::text AS t FROM accounts WHERE id = $1", [a]))!.t;
      expect(t4).toBe(t1);
      // Lift to active clears barred_at.
      await db.pool.query("UPDATE accounts SET status = 'active' WHERE id = $1", [banned]);
      const t5 = (await one<{ barred_at: Date | null }>(db.pool, "SELECT barred_at FROM accounts WHERE id = $1", [banned]))!.barred_at;
      expect(t5).toBeNull();
      // Rolled back transition keeps NULL.
      await db.pool.query("BEGIN");
      await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [b]);
      await db.pool.query("ROLLBACK");
      const tb = (await one<{ barred_at: Date | null }>(db.pool, "SELECT barred_at FROM accounts WHERE id = $1", [b]))!.barred_at;
      expect(tb).toBeNull();

      // Statistics = 0 on every section 4 column and accounts_handle index col 1.
      const colStats = await db.pool.query<{ tbl: string; col: string; attstattarget: number }>(
        `SELECT t.relname AS tbl, a.attname AS col, a.attstattarget
         FROM pg_attribute a
         JOIN pg_class t ON t.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = $1 AND a.attnum > 0 AND NOT a.attisdropped
           AND (t.relname, a.attname) IN (
             ('messages', 'text'),
             ('accounts', 'handle'),
             ('accounts', 'bio'),
             ('accounts', 'install_hash'),
             ('reports', 'text'),
             ('reports', 'evidence_text'),
             ('reports', 'note'),
             ('reports', 'bio'),
             ('sessions', 'token_hash'),
             ('invitations', 'code_hash'),
             ('account_erasures', 'sign_in_hash'),
             ('calls', 'accept_session_digest')
           )`,
        [db.schema],
      );
      expect(colStats.rows).toHaveLength(12);
      for (const row of colStats.rows) {
        expect(row.attstattarget, `${row.tbl}.${row.col}`).toBe(0);
      }

      const idxStat = await one<{ attstattarget: number }>(
        db.pool,
        `SELECT a.attstattarget
         FROM pg_attribute a
         JOIN pg_class i ON i.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = i.relnamespace
         WHERE n.nspname = $1 AND i.relname = 'accounts_handle' AND a.attnum = 1`,
        [db.schema],
      );
      expect(idxStat?.attstattarget).toBe(0);

      // Section 9 indexes (excluding accounts.erased_at, deferred to S2).
      const idxs = await db.pool.query<{ relname: string }>(
        `SELECT c.relname FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relkind = 'i'
           AND c.relname = ANY($2)`,
        [db.schema, ["calls_friendship_id", "friendships_account_a", "friendships_account_b", "friendships_pending_chat_erase"]],
      );
      expect(idxs.rows.map((r) => r.relname).sort()).toEqual([
        "calls_friendship_id",
        "friendships_account_a",
        "friendships_account_b",
        "friendships_pending_chat_erase",
      ]);
    } finally {
      await db.close();
    }
  });

  it("refuses to drop reports_message_id_fkey when a report has message_id with no copy", async () => {
    const db = await setupThrough041();
    try {
      const a = newOpaqueId("acct");
      const b = newOpaqueId("acct");
      const fr = newOpaqueId("fr");
      const msg = newOpaqueId("msg");
      const rpt = newOpaqueId("rpt");

      await seedAccount(db.pool, a, `alice_${a.slice(-6)}`, "active");
      await seedAccount(db.pool, b, `bob_${b.slice(-6)}`, "active");
      const [lo, hi] = [a, b].sort();
      await db.pool.query(
        "INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
        [fr, lo, hi],
      );
      await db.pool.query(
        "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'secret', now())",
        [msg, fr, b],
      );
      // Drop the check temporarily or insert with missing message? Impossible with FK, so
      // simulate a pre-042 report with evidence_text NULL and message_id present, then disable
      // backfill visibility by testing the guard directly via an impossible constraint violation
      // on a message whose text was cleared — wait: text is NOT NULL, so verify a partial copy fails.
      // Actually: if reports has a row with message_id pointing to a message that lacks a copy,
      // the migration's backfill fills it and succeeds; if backfill couldn't find the message, it fails.
      // We verify the migration fails by dropping the FK check inside our pre-042 fixture? No, keep it real:
      // insert a report with message_id NULL? No, that passes. Verify 042 runs cleanly when FK is intact
      // and explicitly test a broken report row (missing message after FK drop) fails the 042 DO guard.
      await db.pool.query("ALTER TABLE reports DROP CONSTRAINT reports_message_id_fkey");
      await db.pool.query(
        `INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
         VALUES ($1, $2, $3, 'chat', 'harassment', $4, now(), now() + interval '30 days')`,
        [rpt, a, b, newOpaqueId("msg")],
      );
      await db.pool.query("DELETE FROM messages WHERE id = $1", [msg]);
      await expect(migrate(db.pool, MIGRATIONS_DIR)).rejects.toThrow(/evidence copy/i);
    } finally {
      await db.close();
    }
  });
});
