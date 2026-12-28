// Migration 043 on a server that runs, with rows, and what a report of the old server becomes.
import { readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { migrate } from "@src/db.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { readReport } from "@src/staff/report.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const FILE = "043_report_call_facts.sql";
const UNDO = `ALTER TABLE reports DROP COLUMN IF EXISTS call_kind, DROP COLUMN IF EXISTS call_at, DROP COLUMN IF EXISTS call_answered,
  DROP COLUMN IF EXISTS call_caller;
  DELETE FROM schema_migrations WHERE filename = '${FILE}'`;
// The report INSERT of the base (safety/routes.ts at 3d222b2a), as an old server sends it.
const OLD_INSERT = `INSERT INTO reports (id, reporter, target, context, category, text, message_id, call_id, created_at, retain_until,
  evidence_text, evidence_sent_at, bio) VALUES ($1,$2,$3,'call','other',NULL,NULL,$4,now(),now() + interval '30 days',NULL,NULL,NULL)`;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  suite = await isolatedDatabase();
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { await app?.close(); await suite?.close(); });
const seen = async (id: string) => {
  const answer = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
  return answer.answer === "shown" ? answer.view.call : answer.answer;
};
const locks = async (pid: number) => (await suite.pool.query<{ t: string; m: string }>(`SELECT relation::regclass::text AS t, mode AS m
  FROM pg_locks WHERE pid = $1 AND granted AND relation IN ('reports'::regclass, 'calls'::regclass, 'accounts'::regclass, 'call_refs'::regclass)
  ORDER BY 1, 2`, [pid])).rows.map((r) => `${r.t}:${r.m}`).join(" ");

describe("M1: a report of the old server after the migration", () => {
  it("staff see the call that is there", async () => {
    const call = await people.friendCall("accepted");
    const id = newOpaqueId("rpt");
    await suite.pool.query(OLD_INSERT, [id, call.callee.accountId, call.caller.accountId, call.id]);
    expect(await seen(id)).toMatchObject({ kind: "friend", answered: true, by: "reported" });
  });
});

describe("M2: the migration with rows and with traffic", () => {
  it("fills 200,000 reports about 200,000 calls, preserved and closed ones too", async () => {
    await suite.pool.query(UNDO);
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id, status, closed_at)
      SELECT 'acct_fill' || i, 'fill_' || translate(i::text, '0123456789', 'abcdefghij'), '2026-12-16', true, gen_random_uuid(),
        CASE WHEN i % 5 = 0 THEN 'closed' ELSE 'active' END, CASE WHEN i % 5 = 0 THEN now() END FROM generate_series(1, 400) i`);
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, removed_at)
      SELECT 'fshp_fill' || i, least('acct_fill' || i, 'acct_fill' || (i + 200)), greatest('acct_fill' || i, 'acct_fill' || (i + 200)), now(),
        CASE WHEN i % 3 = 0 THEN now() END FROM generate_series(1, 200) i`);
    const filler = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1 }); // no statement limit
    await filler.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'call_fill' || i, 'fshp_fill' || (i % 200 + 1),
        'acct_fill' || CASE WHEN i % 2 = 0 THEN i % 200 + 1 ELSE i % 200 + 201 END, 'acct_fill' || CASE WHEN i % 2 = 0 THEN i % 200 + 201 ELSE i % 200 + 1 END,
        'ended', now() - i * interval '1 second', now(), CASE WHEN i % 3 = 0 THEN now() - i * interval '1 second' + interval '7 seconds' END
      FROM generate_series(1, 200000) i`);
    await filler.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until, preserved, preserved_at)
      SELECT 'rpt_fill' || i, 'acct_fill' || (i % 200 + 1), 'acct_fill' || (i % 200 + 201), 'call', 'other', 'call_fill' || i, now(),
        now() + interval '9000 hours', i % 7 = 0, CASE WHEN i % 7 = 0 THEN now() END FROM generate_series(1, 200000) i`);
    await filler.end();
    const text = (await readFile(new URL(`../../projects/yaarian/services/backend/migrations/${FILE}`, import.meta.url), "utf8"))
      .split("\n").filter((line) => !line.startsWith("--")).join("\n");
    const client = await suite.pool.connect();
    const pid = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid as number;
    const out: string[] = [];
    await client.query("BEGIN");
    for (const statement of text.split(";").map((s) => s.trim()).filter(Boolean)) {
      const node = (await client.query("SELECT pg_relation_filenode('reports') AS n")).rows[0].n;
      const from = performance.now();
      const { rowCount } = await client.query(statement);
      const after = (await client.query("SELECT pg_relation_filenode('reports') AS n")).rows[0].n;
      out.push(`${statement.slice(0, 40).replaceAll("\n", " ")}... ${Math.round(performance.now() - from)} ms, rows ${rowCount}, rewritten ${node !== after}, locks ${await locks(pid)}`);
    }
    await client.query("ROLLBACK");
    client.release();
    process.stdout.write(`${out.join("\n")}\n`);
    const from = performance.now();
    await migrate(suite.pool);
    process.stdout.write(`migrate() ${Math.round(performance.now() - from)} ms\n`);
    const { rows } = await suite.pool.query(`SELECT count(*)::int AS n FROM reports r JOIN calls c ON c.id = r.call_id
      WHERE (r.call_kind, r.call_at, r.call_answered, r.call_caller) IS DISTINCT FROM (c.kind, COALESCE(c.accepted_at, c.created_at), c.accepted_at IS NOT NULL, c.caller)`);
    expect(rows[0].n).toBe(0);
    expect((await suite.pool.query("SELECT convalidated FROM pg_constraint WHERE conname = 'reports_call_facts_check' AND conrelid = 'reports'::regclass")).rows)
      .toEqual([{ convalidated: true }]);
  });

  it("neither deadlocks with reports, calls and accepts in flight, nor loses one", async () => {
    await suite.pool.query(UNDO);
    const ringing = await people.friendCall("ringing");
    const reported = await people.friendCall("accepted");
    const appName = (name: string) => { const url = new URL(suite.config.DATABASE_URL); url.searchParams.set("application_name", name); return url.href; };
    const writer = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
    const mover = createAppPool(appName(`mig_${suite.redisPrefix}`.slice(0, 60)));
    const old = await writer.connect();
    try {
      // An old report has read its call and written its row; the migration queues behind it.
      await old.query("BEGIN");
      await old.query("SELECT 1 FROM calls WHERE id = $1", [reported.id]);
      const first = newOpaqueId("rpt");
      await old.query(OLD_INSERT, [first, reported.callee.accountId, reported.caller.accountId, reported.id]);
      const moving = migrate(mover);
      await expect.poll(async () => (await suite.pool.query(`SELECT count(*)::int AS n FROM pg_locks l WHERE NOT granted
        AND relation = 'reports'::regclass AND mode = 'AccessExclusiveLock'`)).rows[0].n).toBe(1);
      // A second old report waits behind it; a call is accepted meanwhile.
      const second = newOpaqueId("rpt");
      const waiting = writer.query(OLD_INSERT, [second, reported.caller.accountId, reported.callee.accountId, reported.id]);
      expect((await people.action(ringing.callee, ringing.id, "accept")).statusCode).toBe(200);
      await old.query("SELECT * FROM calls WHERE id = $1 FOR UPDATE", [reported.id]);
      await old.query("COMMIT");
      await Promise.all([moving, waiting]);
      const { rows } = await suite.pool.query("SELECT id, call_kind FROM reports WHERE id = ANY($1)", [[first, second]]);
      process.stdout.write(`in flight before: ${rows.find((r) => r.id === first)?.call_kind}, queued behind: ${rows.find((r) => r.id === second)?.call_kind}\n`);
      expect(rows).toHaveLength(2);
    } finally {
      old.release(); await writer.end(); await mover.end();
    }
  });
});

describe("M3: a DateStyle other than ISO", () => {
  it("shows whether the server works at all then", async () => {
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=Asia/Kolkata -c DateStyle=SQL`);
    const pool = createAppPool(url.href);
    const odd = buildApp({ config: suite.config, pool, redisPrefix: `${suite.redisPrefix}o`, media: idleMedia });
    try {
      const reply = await odd.inject({ method: "POST", url: "/v1/accounts", payload: { installId: "00000000-0000-4000-8000-000000000001",
        handle: "odd_style", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
      const now = (await pool.query("SELECT now() AS now")).rows[0].now;
      process.stdout.write(`DateStyle SQL: register ${reply.statusCode}, now() reads as ${String(now)}\n`);
    } finally { await odd.close(); await pool.end(); }
  });
});
