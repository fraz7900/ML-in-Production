// Migration 027 on live data. Copy to services/backend/src.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { expect, it } from "vitest";

import { migrate } from "./db.js";
import { retryRoomCleanup } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

const M = "027_one_live_call.sql";
const DIR = new URL("../migrations/", import.meta.url);
const DIGEST = "a".repeat(64);

async function before027() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  await owner.query(`CREATE SCHEMA ${schema}`);
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  for (const f of (await readdir(DIR)).sort().filter((n) => n < M)) {
    await pool.query(await readFile(new URL(f, DIR), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [f]);
  }
  const acct = async (n: number) => (await pool.query<{ id: string }>(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
    SELECT 'acct_' || md5(g::text || $2) , 'h' || left(md5(g::text || $2), 20), '2026-12-16', true FROM generate_series(1, $1) g RETURNING id`, [n, schema])).rows.map((r) => r.id);
  const fship = async (a: string, b: string) => {
    const id = newOpaqueId("fshp");
    await pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())", [id, ...[a, b].sort()]);
    return id;
  };
  const friend = async (a: string, b: string, state: string, ageMin: number, digest: string | null = null, fid?: string) => {
    const id = newOpaqueId("call");
    await pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, accept_session_digest)
      VALUES ($1, $2, $3, $4, $5, now() - $6 * interval '1 minute', now() - $6 * interval '1 minute' + interval '60 s',
        CASE WHEN $5 = 'accepted' THEN now() - $6 * interval '1 minute' END, $7)`, [id, fid ?? await fship(a, b), a, b, state, ageMin, digest]);
    return id;
  };
  const practice = async (a: string, b: string, ageMin: number, id: string = newOpaqueId("call")) => {
    const req = newOpaqueId("treq");
    await pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      VALUES ($1, 'practice', $2, $3, 'en', 'practice_together', 'accepted', $4, now() - interval '120 min', now() - interval '115 min', now() - interval '118 min')`, [req, a, b, randomUUID()]);
    await pool.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest)
      VALUES ($1, 'practice', $2, $3, $4, 'accepted', now() - $5 * interval '1 minute', now() - $5 * interval '1 minute', now() - $5 * interval '1 minute' + interval '30 min', $6)`,
    [id, req, a, b, ageMin, DIGEST]);
    return id;
  };
  const rows = async () => (await pool.query<{ id: string; caller: string; callee: string; state: string; end_kind: string | null; accept_session_digest: string | null; ended_at: Date | null }>(
    "SELECT * FROM calls ORDER BY id")).rows;
  const close = async () => { await pool.end(); await owner.query(`DROP SCHEMA ${schema} CASCADE`); await owner.end(); await db.close(); };
  return { db, pool, acct, fship, friend, practice, rows, close };
}

it("loser with digest, provisioning record, bound clean-up and participants; practice loser; clean-up settles them", async () => {
  const s = await before027();
  try {
    const [a, b, c, d, e] = await s.acct(5) as [string, string, string, string, string];
    const loser = await s.friend(a, b, "accepted", 30, DIGEST);
    const keep = await s.friend(b, c, "accepted", 5, DIGEST);
    const practiceLoser = await s.practice(c, d, 20);
    const ringLoser = await s.friend(c, e, "ringing", 0);
    await s.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'n1', 'accept', 'sending')", [loser]);
    await s.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, attempts, retry_at) VALUES ($1, 'RM_old', 7, now() + interval '1 hour')", [loser]);
    await s.pool.query("INSERT INTO call_participants VALUES ($1, $2, 'cp_1')", [loser, a]);
    await migrate(s.pool);
    const by = Object.fromEntries((await s.rows()).map((r) => [r.id, r]));
    expect(by[keep]).toMatchObject({ state: "accepted", accept_session_digest: DIGEST });
    expect(by[loser]).toMatchObject({ state: "ended", end_kind: "legacy", accept_session_digest: null });
    expect(by[practiceLoser]).toMatchObject({ state: "ended", end_kind: "legacy", accept_session_digest: null });
    expect(by[ringLoser]).toMatchObject({ state: "expired", end_kind: null, ended_at: null });
    const cleanup = await s.pool.query("SELECT call_id, stale_sid, attempts, retry_at <= clock_timestamp() AS due FROM room_cleanup");
    expect(cleanup.rows).toHaveLength(3);
    expect(cleanup.rows.find((r) => r.call_id === loser)).toMatchObject({ stale_sid: null, attempts: 7, due: true });
    const rooms = new Map([[loser, { nonce: "n1", sid: "RM_x" }], [practiceLoser, { nonce: "n2", sid: "RM_y" }], [keep, { nonce: "n3", sid: "RM_z" }]]);
    const media = { probe: async (id: string) => rooms.get(id) ?? null, close: async (id: string) => { rooms.delete(id); } };
    await retryRoomCleanup({ pool: s.pool, media, config: s.db.config, warnRoomCleanup: () => undefined } as never);
    expect([...rooms.keys()]).toEqual([keep]);
    expect((await s.pool.query("SELECT 1 FROM room_cleanup UNION ALL SELECT 1 FROM room_provisioning")).rowCount).toBe(0);
  } finally { await s.close(); }
}, 60_000);

it("random live data: greedy choice is right, no survivor overlap, every loser cleaned; second run refuses and changes nothing", async () => {
  const s = await before027();
  try {
    const people = await s.acct(60);
    const seen = new Set<string>();
    const all: Array<{ id: string; a: string; b: string; accepted: boolean; age: number }> = [];
    for (let i = 0; i < 150; i++) {
      const a = people[Math.floor(Math.random() * 60)]!; const b = people[Math.floor(Math.random() * 60)]!;
      if (a === b || seen.has([a, b].sort().join())) continue;
      seen.add([a, b].sort().join());
      const accepted = Math.random() < 0.5; const age = i;
      all.push({ id: await s.friend(a, b, accepted ? "accepted" : "ringing", age, accepted ? DIGEST : null), a, b, accepted, age });
    }
    const busy = new Set<string>(); const want = new Set<string>();
    for (const c of [...all].sort((x, y) => Number(y.accepted) - Number(x.accepted) || x.age - y.age)) {
      if (busy.has(c.a) || busy.has(c.b)) continue;
      busy.add(c.a).add(c.b); want.add(c.id);
    }
    await migrate(s.pool);
    const rows = await s.rows();
    expect(new Set(rows.filter((r) => ["ringing", "accepted"].includes(r.state)).map((r) => r.id))).toEqual(want);
    expect((await s.pool.query("SELECT 1 FROM room_cleanup")).rowCount).toBe(all.length - want.size);
    // Raw second run (the loader would skip it): one transaction, fails on the name, nothing changes.
    await expect(s.pool.query(await readFile(new URL(M, DIR), "utf8"))).rejects.toMatchObject({ code: "42P07" });
    expect(await s.rows()).toEqual(rows);
    console.log("live", all.length, "kept", want.size);
  } finally { await s.close(); }
}, 60_000);

it("a call being created by the old server while 027 waits is not missed, and nothing deadlocks", async () => {
  const s = await before027();
  const old = await s.pool.connect();
  try {
    const [a, b, c] = await s.acct(3) as [string, string, string];
    const [ab, bc] = [await s.fship(a, b), await s.fship(b, c)];
    await s.friend(a, b, "ringing", 0, null, ab);
    await old.query("BEGIN");
    await old.query("SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND caller = $1 FOR UPDATE", [c]);
    const running = migrate(s.pool);
    await expect.poll(async () => (await s.pool.query("SELECT 1 FROM pg_locks WHERE NOT granted AND mode = 'AccessExclusiveLock' AND relation = 'calls'::regclass")).rowCount, { timeout: 4000 }).toBe(1);
    await old.query(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
      VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '1 minute') ON CONFLICT DO NOTHING`, [newOpaqueId("call"), bc, b, c]);
    await old.query("COMMIT");
    await running;
    expect((await s.rows()).map((r) => r.state).sort()).toEqual(["expired", "ringing"]);
  } finally { old.release(); await s.close(); }
}, 60_000);

it("a practice row with an id the new rule refuses stops 027 as a whole (no such row can exist today)", async () => {
  const s = await before027();
  try {
    const [a, b] = await s.acct(2) as [string, string];
    await s.practice(a, b, 5, "free text");
    const rows = await s.rows();
    await expect(migrate(s.pool)).rejects.toMatchObject({ constraint: "calls_talk_id_shape" });
    expect(await s.rows()).toEqual(rows);
    expect((await s.pool.query("SELECT 1 FROM schema_migrations WHERE filename = $1", [M])).rowCount).toBe(0);
  } finally { await s.close(); }
}, 60_000);
