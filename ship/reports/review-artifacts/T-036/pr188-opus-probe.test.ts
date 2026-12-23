// PR #188 (T-036) Opus round 1 probes. Copy into services/backend/src/ to run; not part of the PR.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { migrate } from "./db.js";
import { orderedPair } from "./friends.js";
import { deleteExpiredReports, preserveReport } from "./safety/routes.js";
import { isolatedDatabase } from "./test-db.js";

type User = RegisterResponse;
const GATE = 918_836;
const say = (line: string) => process.stdout.write(`[probe] ${line}\n`);

describe("route", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  const logs: string[] = [];
  let n = 0;
  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, log: (line) => logs.push(line) });
    await app.ready();
  }, 40_000);
  afterAll(async () => { await app?.close(); await db?.close(); });

  const send = (user: User, url: string, payload: object, via = app) =>
    via.inject({ method: "POST", url, headers: { authorization: `Bearer ${user.sessionToken}` }, payload });
  async function user(): Promise<User> {
    const r = await app.inject({ method: "POST", url: "/v1/accounts", remoteAddress: `10.9.0.${++n}`, payload: {
      installId: randomUUID(), handle: `probe_${n}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(r.json());
  }
  async function setup(text: string) {
    const [me, target] = [await user(), await user()];
    const fshp = newOpaqueId("fshp");
    await db.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,now())",
      [fshp, ...orderedPair(me.accountId, target.accountId)]);
    const msg = newOpaqueId("msg");
    await db.pool.query("INSERT INTO messages VALUES ($1,$2,$3,$4,'2026-10-25T01:30:00.123456+00')", [msg, fshp, target.accountId, text]);
    return { me, target, msg };
  }
  const body = (s: { target: User; msg: string }, extra: object = {}) =>
    ({ targetAccountId: s.target.accountId, category: "harassment", context: "chat", messageId: s.msg, ...extra });
  const stored = async (me: User) => (await db.pool.query("SELECT id, evidence_text FROM reports WHERE reporter = $1", [me.accountId])).rows;

  // Pauses the route's INSERT after its values are bound, runs `during`, then lets it continue.
  async function paused(s: Awaited<ReturnType<typeof setup>>, during: () => Promise<void>) {
    await db.pool.query(`CREATE FUNCTION zz_gate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(${GATE}); RETURN NEW; END; $$;
      CREATE TRIGGER zz_gate BEFORE INSERT ON reports FOR EACH ROW EXECUTE FUNCTION zz_gate()`);
    const holder = await db.pool.connect();
    try {
      await holder.query("SELECT pg_advisory_lock($1)", [GATE]);
      const reply = send(s.me, "/v1/reports", body(s)).then((r) => r);
      await vi.waitFor(async () => {
        const { rowCount } = await holder.query(`SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid)
          WHERE l.locktype = 'advisory' AND NOT l.granted AND l.objid = $1 AND a.application_name = current_setting('application_name')`, [GATE]);
        expect(rowCount).toBe(1);
      }, 5_000);
      const locks = await holder.query(`SELECT c.relname, l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
        JOIN pg_stat_activity a USING (pid) WHERE a.application_name = current_setting('application_name') AND a.pid <> pg_backend_pid()
        AND c.relkind = 'r' AND l.mode <> 'AccessShareLock' ORDER BY 1, 2`);
      say(`table locks above ACCESS SHARE at the paused INSERT: ${JSON.stringify(locks.rows)}`);
      await during();
      await holder.query("SELECT pg_advisory_unlock($1)", [GATE]);
      return await reply;
    } finally {
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
      await db.pool.query("DROP TRIGGER zz_gate ON reports; DROP FUNCTION zz_gate()");
    }
  }

  it("Q1: a message edited between the read and the INSERT stores what the read saw", async () => {
    const s = await setup("original words");
    const r = await paused(s, async () => { await db.pool.query("UPDATE messages SET text = 'edited' WHERE id = $1", [s.msg]); });
    expect(r.statusCode).toBe(204);
    expect((await stored(s.me))[0]?.evidence_text).toBe("original words");
  });

  it("Q1/Q2: a message deleted between the read and the INSERT", async () => {
    const s = await setup("marker-vanish-188");
    const from = logs.length;
    const r = await paused(s, async () => { await db.pool.query("DELETE FROM messages WHERE id = $1", [s.msg]); });
    say(`vanished message: ${r.statusCode} ${r.body}, stored ${(await stored(s.me)).length}`);
    expect(r.body + logs.slice(from).join("")).not.toContain("marker-vanish");
  });

  it("Q2: a NUL in the reporter's note makes the INSERT fail (check docker logs for the marker)", async () => {
    const s = await setup("marker-nul-188");
    const r = await send(s.me, "/v1/reports", body(s, { text: "a\u0000b" }));
    say(`NUL note: ${r.statusCode} ${r.body}, stored ${(await stored(s.me)).length}`);
    expect(r.body + logs.join("")).not.toContain("marker-nul");
  });

  it("Q4: the copy goes with an expired report and stays with a preserved one", async () => {
    const a = await setup("goes");
    const b = await setup("stays");
    for (const s of [a, b]) expect((await send(s.me, "/v1/reports", body(s))).statusCode).toBe(204);
    expect(await preserveReport(db.pool, (await stored(b.me))[0].id)).toBe(true);
    await db.pool.query("UPDATE reports SET retain_until = now() - interval '1 s' WHERE reporter = $1", [a.me.accountId]);
    await deleteExpiredReports(db.pool);
    expect(await stored(a.me)).toEqual([]);
    expect((await stored(b.me))[0]?.evidence_text).toBe("stays");
    await expect(db.pool.query("DELETE FROM messages WHERE id = $1", [b.msg])).rejects.toMatchObject({ code: "23503" });
    await expect(db.pool.query("UPDATE reports SET message_id = NULL WHERE reporter = $1", [b.me.accountId]))
      .rejects.toMatchObject({ constraint: "reports_evidence_check" });
  });

  it("Q5: sent_at survives any session TimeZone and DateStyle", async () => {
    for (const zone of ["UTC", "Asia/Kolkata", "America/St_Johns", "Europe/London", "Africa/Monrovia"]) {
      for (const style of ["ISO,MDY", "ISO,DMY", "SQL,DMY", "Postgres,MDY", "German"]) {
        const url = new URL(db.config.DATABASE_URL);
        url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=${zone} -c DateStyle=${style}`);
        const pool = createAppPool(url.href, 4);
        const other = buildApp({ ...db, pool, log: () => undefined });
        try {
          const s = await setup("time");
          const status = (await send(s.me, "/v1/reports", body(s), other)).statusCode;
          const { rows } = await db.pool.query(`SELECT r.evidence_sent_at = m.sent_at AS same, (r.evidence_sent_at - m.sent_at)::text AS off
            FROM reports r JOIN messages m ON m.id = r.message_id WHERE reporter = $1`, [s.me.accountId]);
          const sql = await pool.query(`SELECT current_setting('DateStyle') AS style,
            (sent_at::text)::timestamptz - sent_at AS off FROM messages WHERE id = $1`, [s.msg]).catch((e: Error) => ({ rows: [{ error: e.message }] }));
          say(`${zone} ${style}: route ${status} ${JSON.stringify(rows[0] ?? null)} sql ${JSON.stringify(sql.rows[0])}`);
          if (rows[0]) expect(rows[0].same).toBe(true);
        } finally { await other.close(); await pool.end().catch(() => undefined); }
      }
    }
  }, 60_000);
});

describe("migration 025", () => {
  const OLD_INSERT = `INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
    VALUES ($1,'acct_a','acct_b','chat','other','msg_1',now(),now() + interval '30 days')`;
  async function at024(run: (pool: Pool) => Promise<void>) {
    const db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    const schema = `probe_${randomUUID().replaceAll("-", "")}`;
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href });
    try {
      await db.pool.query(`CREATE SCHEMA ${schema}`);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      const dir = new URL("../migrations/", import.meta.url);
      for (const file of (await readdir(dir)).sort().filter((name) => name < "025")) {
        await pool.query(await readFile(new URL(file, dir), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
        ('acct_a','pa','2026-12-16',true),('acct_b','pb','2026-12-16',true);
        INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_1','acct_a','acct_b',now());
        INSERT INTO messages VALUES ('msg_1','fshp_1','acct_b','words',now())`);
      await run(pool);
    } finally {
      await pool.end();
      await db.pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.close();
    }
  }

  it("Q3: old server around the migration: in flight before it, and queued behind it", async () => {
    await at024(async (pool) => {
      const [before, after] = [await pool.connect(), await pool.connect()];
      const waiting = async (count: number) => vi.waitFor(async () => {
        const { rows } = await pool.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND relation = 'reports'::regclass");
        expect(rows[0].n).toBe(count);
      }, 5_000);
      await before.query("BEGIN");
      await before.query(OLD_INSERT, ["rpt_before"]);
      const migrating = migrate(pool);
      await waiting(1);
      const late = after.query(OLD_INSERT, ["rpt_late"]);
      await waiting(2);
      await before.query("COMMIT");
      await migrating;
      await late;
      before.release(); after.release();
      const { rows } = await pool.query("SELECT id, message_id, evidence_text FROM reports ORDER BY id");
      say(`old server around 025: ${JSON.stringify(rows)}`);
      expect(rows[0].evidence_text).toBe("words");
    });
  }, 40_000);

  it("Q3: time on 100,000 reports", async () => {
    await at024(async (pool) => {
      await pool.query(`INSERT INTO messages SELECT 'm' || i, 'fshp_1', 'acct_b', repeat('x', 300), now() FROM generate_series(1, 100000) i;
        INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until)
        SELECT 'r' || i, 'acct_a', 'acct_b', 'chat', 'other', 'm' || i, now(), now() + interval '30 days' FROM generate_series(1, 100000) i`);
      const start = Date.now();
      await migrate(pool);
      say(`025 on 100,000 reports: ${Date.now() - start} ms`);
      const { rows } = await pool.query("SELECT count(*)::int AS n FROM reports WHERE evidence_text IS NULL");
      expect(rows[0].n).toBe(0);
    });
  }, 60_000);
});
