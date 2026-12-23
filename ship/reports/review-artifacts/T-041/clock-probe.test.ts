import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isolatedDatabase } from "./test-db.js";

const id = (p: string) => `${p}_${randomUUID().replaceAll("-", "")}`;
const WORDS = ["accepted", "cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block", "withdrawn_staff", "withdrawn_switch"];
const RAW = "clock_timestamp()";
const RULE = "GREATEST(clock_timestamp(), created_at)";
const AFTER = "talk_requests_closed_after_created_check";
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let pool: Pool;
beforeAll(async () => { db = await isolatedDatabase(); pool = db.pool; }, 30_000);
afterAll(async () => { await db?.close(); }, 30_000);
type Q = Pool | PoolClient;
const account = async () => {
  const a = id("acct");
  await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)", [a, a.slice(0, 24)]);
  return a;
};
// `ahead`: how far created_at lies after the clock now, as after a step back.
async function ask(q: Q, ahead = "0 seconds", people?: [string, string], ttl = "60 seconds") {
  const [x, y] = people ?? [await account(), await account()];
  const r = id("treq");
  await q.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp() + $5::interval AS now)
    INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
    SELECT $1,'practice',$2,$3,'en','practice_together',$4, now, now + $6::interval FROM t`, [r, x, y, randomUUID(), ahead, ttl]);
  return { r, x, y };
}
const close = (q: Q, r: string, word: string, when: string) => q.query(
  `UPDATE talk_requests SET status = $2, closed_at = ${when} WHERE id = $1 AND status = 'pending' RETURNING closed_at = created_at AS same`, [r, word]);
const outcome = (p: Promise<unknown>) => p.then(() => "ok", (e: { constraint?: string; code?: string }) => e.constraint ?? e.code);

describe("closing rule", () => {
  it("closed_at = created_at is allowed for every word, by UPDATE and by INSERT", async () => {
    for (const w of WORDS) {
      expect((await close(pool, (await ask(pool)).r, w, "created_at")).rows).toEqual([{ same: true }]);
      await pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, status, created_at, expires_at, closed_at)
        VALUES ($1,'practice',$2,$3,'en','practice_together',$4,$5,'2026-12-02','2026-12-02 00:00:00.000001','2026-12-02')`,
      [id("treq"), await account(), await account(), randomUUID(), w]);
    }
  });
  it("clock two seconds back: raw is refused for every word, the rule passes for every word", async () => {
    for (const w of WORDS) {
      const raw = await outcome(close(pool, (await ask(pool, "2 seconds")).r, w, RAW));
      const rule = (await close(pool, (await ask(pool, "2 seconds")).r, w, RULE)).rows;
      expect([w, raw, rule]).toEqual([w, AFTER, [{ same: true }]]);
    }
  });
  it("made and closed in one transaction: now() is refused with no clock step", async () => {
    const c = await pool.connect();
    const out: unknown[] = [];
    try {
      for (const when of [RAW, RULE, "now()"]) {
        await c.query("BEGIN");
        const { r } = await ask(c);
        out.push(await outcome(close(c, r, "declined", when)));
        await c.query("ROLLBACK");
      }
    } finally { c.release(); }
    expect(out).toEqual(["ok", "ok", AFTER]);
  });
  it("without the rule the refusal rolls back the block it belongs to; with it the block stays", async () => {
    const seen: unknown[] = [];
    for (const when of [RAW, RULE]) {
      const { r, x, y } = await ask(pool, "2 seconds");
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("INSERT INTO blocks (blocker, target) VALUES ($1,$2)", [y, x]);
        const res = await outcome(close(c, r, "withdrawn_block", when));
        await c.query(res === "ok" ? "COMMIT" : "ROLLBACK");
        seen.push([res, (await pool.query("SELECT 1 FROM blocks WHERE blocker = $1", [y])).rowCount]);
      } finally { c.release(); }
    }
    expect(seen).toEqual([[AFTER, 0], ["ok", 1]]);
  });
  it("one row ahead of the clock refuses a whole batch without the rule", async () => {
    const ids = [(await ask(pool)).r, (await ask(pool, "2 seconds")).r, (await ask(pool)).r];
    const batch = (when: string) => pool.query(
      `UPDATE talk_requests SET status = 'withdrawn_switch', closed_at = ${when} WHERE id = ANY($1) AND status = 'pending'`, [ids]);
    expect(await outcome(batch(RAW))).toBe(AFTER);
    expect((await pool.query("SELECT 1 FROM talk_requests WHERE id = ANY($1) AND status = 'pending'", [ids])).rowCount).toBe(3);
    expect((await batch(RULE)).rowCount).toBe(3);
  });
  it("accept: two clock reads can disagree at expires_at, one read cannot", async () => {
    const short = async () => (await ask(pool, "0 seconds", undefined, "400 milliseconds")).r;
    // The delay between the two reads is made here; in real use the window is very small.
    const two = await outcome(pool.query(`UPDATE talk_requests SET status = 'accepted',
      closed_at = GREATEST((SELECT clock_timestamp() FROM (SELECT pg_sleep(0.6) OFFSET 0) s WHERE s.pg_sleep IS NOT NULL), created_at)
      WHERE id = $1 AND expires_at > clock_timestamp()`, [await short()]));
    const r = await short();
    await pool.query("SELECT pg_sleep(0.6)");
    const once = await pool.query(`WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
      UPDATE talk_requests q SET status = CASE WHEN GREATEST(t.now, q.created_at) < q.expires_at THEN 'accepted' ELSE 'expired' END,
        closed_at = GREATEST(t.now, q.created_at) FROM t WHERE q.id = $1 AND q.status = 'pending' RETURNING q.status`, [r]);
    console.log("two reads:", two, "one read:", JSON.stringify(once.rows));
    expect(once.rows).toEqual([{ status: "expired" }]);
  });
});

describe("claims in the comment and the PR text", () => {
  it("204: a stored generated column makes every close fail, a plain one does not", async () => {
    await pool.query("ALTER TABLE talk_requests ADD COLUMN plain int DEFAULT 1");
    await close(pool, (await ask(pool)).r, "declined", RULE);
    await pool.query("ALTER TABLE talk_requests ADD COLUMN gen text GENERATED ALWAYS AS (upper(kind)) STORED");
    const out: unknown[] = [];
    for (const w of WORDS) out.push(await outcome(close(pool, (await ask(pool)).r, w, RULE)));
    await pool.query("ALTER TABLE talk_requests DROP COLUMN gen, DROP COLUMN plain");
    expect(out).toEqual(WORDS.map(() => "talk_requests_guard"));
  });
  it("203: what an UPDATE or DELETE of calls can do", async () => {
    const call = async (r: string, x: string, y: string) => {
      const c = id("call");
      await pool.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at)
        VALUES ($1,'practice',$2,$3,$4,'accepted',now(),now(),now() + interval '30 minutes')`, [c, r, x, y]);
      return c;
    };
    const run = (sql: string, args: unknown[]) => outcome(pool.query(sql, args));
    const end = (c: string) => pool.query("UPDATE calls SET state='ended', ended_at=now(), end_kind='hangup' WHERE id=$1", [c]);
    const one = await ask(pool);
    await close(pool, one.r, "accepted", RULE);
    const two = await ask(pool, "0 seconds", [one.x, one.y]);
    await close(pool, two.r, "accepted", RULE);
    const c1 = await call(one.r, one.x, one.y);
    await end(c1);
    const res: Record<string, unknown> = {};
    res.secondCall = await outcome(call(one.r, one.x, one.y));
    res.reopen = await run("UPDATE calls SET state='accepted', ended_at=NULL, end_kind=NULL WHERE id=$1", [c1]);
    await end(c1);
    res.swapPeople = await run("UPDATE calls SET caller=callee, callee=caller WHERE id=$1", [c1]);
    res.changeKind = await run("UPDATE calls SET kind='open' WHERE id=$1", [c1]);
    res.moveToOtherRequest = await run("UPDATE calls SET talk_request_id=$2 WHERE id=$1", [c1, two.r]);
    const c2 = await call(one.r, one.x, one.y);
    await end(c2);
    res.deleteCall = await run("DELETE FROM calls WHERE id=$1", [c2]);
    res.callAfterDelete = await outcome(call(one.r, one.x, one.y));
    const version = await pool.query<{ server_version: string }>("SHOW server_version");
    console.log(JSON.stringify(res), version.rows[0]?.server_version);
  });
});
