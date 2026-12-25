// Migration 037 on a filled table, beside a server that goes on; number 036 that comes later; going back.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { deleteExpiredReports, preserveReport } from "../../projects/yaarian/services/backend/src/safety/routes.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const { Pool } = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url))("pg");
const DIR = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
const WITH036 = new URL("./copies/with036/", import.meta.url);
const tell = (name: string, value: unknown) => process.stdout.write(`PROBE ${name}: ${JSON.stringify(value)}\n`);
const ROWS = 100_000;

it("037 on a filled table", async () => {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `k1opus_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}`, application_name: schema });
  const q = async (text: string, args: unknown[] = []) => (await pool.query(text, args)).rows;
  try {
    await owner.query(`CREATE SCHEMA ${schema}`);
    await q("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const f of (await readdir(DIR)).sort().filter((n) => n < "036")) {
      await pool.query(await readFile(new URL(f, DIR), "utf8"));
      await q("INSERT INTO schema_migrations VALUES ($1)", [f]);
    }
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_a','m_a','2026-12-16',true),('acct_b','m_b','2026-12-16',true)`);
    await q(`INSERT INTO reports (id, reporter, target, context, category, text, created_at, preserved, preserved_at, retain_until)
      SELECT 'rpt_' || g, 'acct_a', 'acct_b', 'profile', 'other', repeat('t', 300), now(), g % 10 = 0, CASE WHEN g % 10 = 0 THEN now() END,
        now() + interval '400 days' FROM generate_series(1, $1::int) g`, [ROWS]);
    const file = () => q("SELECT pg_relation_filenode('reports')::int AS node, pg_size_pretty(pg_relation_size('reports')) AS size");
    const sum = () => q(`SELECT md5(string_agg(md5((to_jsonb(r) - ARRAY['opened_at','closed_at','closed_by','outcome','note'])::text), '' ORDER BY id)) AS md5 FROM reports r`);
    const [node, before] = [await file(), await sum()];
    const scans = () => owner.query("SELECT coalesce(seq_scan,0)::int s, coalesce(seq_tup_read,0)::int t FROM pg_stat_all_tables WHERE schemaname=$1 AND relname='reports'", [schema]).then((r: any) => r.rows[0]);
    await new Promise((r) => setTimeout(r, 1500));
    const scanned = await scans();

    // A report that is being stored (its transaction is open) when the migration comes; then others behind it.
    const busy = await pool.connect();
    await busy.query("BEGIN");
    await busy.query("SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts");
    const insert = (id: string) => `INSERT INTO reports (id, reporter, target, context, category, text, message_id, call_id, created_at, retain_until, evidence_text, evidence_sent_at)
      VALUES ('${id}','acct_a','acct_b','profile','other',NULL,NULL,NULL,now(),now()+interval '30 days',NULL,NULL)`;
    await busy.query(insert("rpt_busy"));
    const started = performance.now();
    const migrated = migrate(pool).then(() => performance.now());
    await expect.poll(async () => (await q("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'", [schema]))[0].n).toBe(1);
    const behind = q(insert("rpt_behind")).then(() => performance.now());
    await new Promise((r) => setTimeout(r, 300));
    const released = performance.now();
    await busy.query("COMMIT");
    busy.release();
    const [done, stored] = [await migrated, await behind];
    tell("ms", { waited: Math.round(released - started), afterRelease: Math.round(done - released), behindAfterRelease: Math.round(stored - released) });
    await new Promise((r) => setTimeout(r, 1500));
    tell("rows read by the migration", { before: scanned, after: await scans() });
    await q("DELETE FROM reports WHERE id IN ('rpt_busy','rpt_behind') ");
    tell("rewritten", { node, now: await file(), same: JSON.stringify(before) === JSON.stringify(await sum()) });
    tell("validated", await q("SELECT convalidated FROM pg_constraint WHERE conname='reports_result_check' AND conrelid='reports'::regclass"));
    const at = performance.now();
    await q("ALTER TABLE reports VALIDATE CONSTRAINT reports_result_check");
    tell("validating would take ms", Math.round(performance.now() - at));

    // 036 comes after 037 has run; and a new database gets both.
    await migrate(pool, WITH036);
    tell("036 later", await q("SELECT filename FROM schema_migrations WHERE filename > '035' ORDER BY 1"));
    // Going back: the older server starts (it does not have 036 or 037), stores, preserves and deletes, also a closed one.
    await migrate(pool, DIR);
    await q("UPDATE reports SET opened_at=now(), closed_at=now(), closed_by='s1', outcome='no_breach', note='x', retain_until=now()-interval '1 second' WHERE id='rpt_1'");
    await q(insert("rpt_old"));
    tell("older server", { preserve: await preserveReport(pool, "rpt_old"), deleted: await deleteExpiredReports(pool), left: await q("SELECT id FROM reports WHERE id IN ('rpt_1','rpt_old')") });
    tell("migration lock", await q("SELECT tgenabled, tgtype::int FROM pg_trigger WHERE tgname='staff_log_no_change' AND tgrelid='staff_log'::regclass"));
  } finally {
    await pool.end();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.end();
    await db.close();
  }
});
