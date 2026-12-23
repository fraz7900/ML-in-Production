// Run inside src/ of a backend copy. Migration 027 on old and rule-breaking rows, twice, and how long it holds the table.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

const dir = new URL("../migrations/", import.meta.url);
const FILE = "027_one_live_call.sql";
const D = "a".repeat(64);
const say = (what: string, value: unknown) => process.stdout.write(`${what} ${JSON.stringify(value)}\n`);

async function before027() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href, max: 1 });
  await owner.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url.href, max: 4, options: `-c search_path=${schema}` });
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  for (const file of (await readdir(dir)).sort().filter((name) => name < FILE)) {
    await pool.query(await readFile(new URL(file, dir), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
  }
  return { pool, close: async () => {
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
    await db.close();
  } };
}
const people = (pool: Pool, prefix: string, n: number) => pool.query(
  `INSERT INTO accounts (id, handle, terms_version, declared_adult)
   SELECT 'acct_' || $1::text || lpad(i::text, 22, '0'), $1::text || i, '2026-12-16', true FROM generate_series(1, $2::int) i`, [prefix, n]);

it("old rows, rule-breaking rows, a digest, a pending room, a bound clean-up; then twice", async () => {
  const s = await before027();
  try {
    await people(s.pool, "p", 9);
    const p = (i: number) => `acct_p${String(i).padStart(22, "0")}`;
    const call = async (a: number, b: number, state: string, minute: number, extra = "") => {
      const [lo, hi] = [p(a), p(b)].sort();
      const f = (await s.pool.query<{ id: string }>(`INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,now())
        ON CONFLICT DO NOTHING RETURNING id`, [newOpaqueId("fshp"), lo, hi])).rows[0]?.id
        ?? (await s.pool.query<{ id: string }>("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [lo, hi])).rows[0]!.id;
      const id = newOpaqueId("call");
      await s.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, accept_session_digest)
        VALUES ($1,$2,$3,$4,$5, timestamptz '2026-12-02' + $6 * interval '1 minute', timestamptz '2026-12-02' + ($6 + 1) * interval '1 minute',
        CASE WHEN $5 = 'accepted' ${extra} THEN timestamptz '2026-12-02' + $6 * interval '1 minute' END, CASE WHEN $5 = 'accepted' ${extra} THEN $7 END)`,
        [id, f, p(a), p(b), state, minute, D]);
      return id;
    };
    const ids: Record<string, string> = {
      "1-2 accepted old": await call(1, 2, "accepted", 1),
      "2-3 accepted new": await call(2, 3, "accepted", 5),
      "3-4 ringing newest": await call(3, 4, "ringing", 9),
      "4-1 ringing": await call(4, 1, "ringing", 3),
      "5-6 accepted, no accepted_at": await call(5, 6, "accepted", 2, "AND false"),
      "6-7 accepted, same minute": await call(6, 7, "accepted", 2),
      "8-9 declined": await call(8, 9, "declined", 1),
      "8-9 expired": await call(8, 9, "expired", 2),
      "8-9 ringing alone": await call(8, 9, "ringing", 3),
    };
    await s.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'accept', 'ambiguous')", [ids["1-2 accepted old"], newOpaqueId("room")]);
    await s.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, retry_at) VALUES ($1, 'RM_old', now() + interval '1 hour')", [ids["1-2 accepted old"]]);
    const all = async () => (await s.pool.query("SELECT to_jsonb(c) AS c FROM calls c ORDER BY id")).rows.map((r) => r.c);
    await migrate(s.pool);
    const after = await all();
    for (const [name, id] of Object.entries(ids)) {
      const row = after.find((r) => r.id === id);
      const due = (await s.pool.query("SELECT stale_sid, retry_at <= clock_timestamp() AS due FROM room_cleanup WHERE call_id = $1", [id])).rows[0] ?? null;
      say("ROW", { name, state: row.state, end_kind: row.end_kind, ended: row.ended_at !== null, digest: row.accept_session_digest !== null, cleanup: due });
    }
    const provisioning = (await s.pool.query("SELECT count(*)::int AS n FROM room_provisioning")).rows[0].n;
    await migrate(s.pool);
    const raw = await s.pool.query(await readFile(new URL(FILE, dir), "utf8")).then(() => "applied", (e: { code: string; message: string }) => `${e.code} ${e.message}`);
    say("TWICE", { rawSecondRun: raw, unchanged: JSON.stringify(await all()) === JSON.stringify(after), provisioningKept: provisioning });
    expect(await all()).toEqual(after);
    const doubled = await s.pool.query("SELECT who FROM calls, unnest(ARRAY[caller, callee]) who WHERE state IN ('ringing','accepted') GROUP BY who HAVING count(*) > 1");
    expect(doubled.rows).toEqual([]);
  } finally { await s.close(); }
}, 60_000);

it.each([[0, 200_000], [200, 200_000], [1_000, 200_000], [2_000, 0]])("time with %i live and %i ended calls", async (live, ended) => {
  const s = await before027();
  try {
    const n = Math.max(2 * live, 2);
    await people(s.pool, "q", n);
    await s.pool.query(`INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'fshp_' || lpad(i::text, 22, '0'), 'acct_q' || lpad((2*i-1)::text, 22, '0'), 'acct_q' || lpad((2*i)::text, 22, '0'), now()
      FROM generate_series(1, $1::int / 2) i`, [n]);
    const add = (count: number, tag: string, state: string) => s.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'call_' || $2::text || lpad(i::text, 22, '0'), 'fshp_' || lpad(k::text, 22, '0'), 'acct_q' || lpad((2*k-1)::text, 22, '0'), 'acct_q' || lpad((2*k)::text, 22, '0'),
        $3, now(), now() + interval '1 minute' FROM (SELECT i, 1 + (i - 1) % ($4::int / 2) AS k FROM generate_series(1, $1::int) i) x`, [count, tag, state, n]);
    await add(ended, "e", "ended");
    await add(live, "l", "ringing");
    await s.pool.query("ANALYZE calls");
    const start = performance.now();
    await migrate(s.pool);
    const migration = Math.round(performance.now() - start);
    const timed = async (sql: string, args: unknown[] = []) => { const t = performance.now(); await s.pool.query(sql, args); return Number((performance.now() - t).toFixed(1)); };
    const one = "call_l" + "1".padStart(22, "0");
    say("TIME", { live, ended, migrationMs: migration, ...(live ? {
      acceptMs: await timed("UPDATE calls SET state = 'accepted', accepted_at = now() WHERE id = $1", [one]),
      roomReadyMs: await timed("UPDATE calls SET room_ready_at = now() WHERE id = $1", [one]),
      endMs: await timed("UPDATE calls SET state = 'ended' WHERE id = $1", [one]),
    } : {}) });
    expect(migration).toBeLessThan(60_000);
  } finally { await s.close(); }
}, 90_000);
