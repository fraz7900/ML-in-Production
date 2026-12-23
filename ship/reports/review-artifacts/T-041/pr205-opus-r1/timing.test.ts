// Can a caller tell "busy" from "switched off" by the time of the reply? Same process, interleaved, order swapped each round.
// Copy to services/backend/src and run alone.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { RateLimiter } from "./limits.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Suite;
beforeAll(async () => { vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined); suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);

const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)]!;
// Chance that a random "busy" reply is slower than a random "off" reply: 0.5 means no signal.
const auc = (xs: number[], ys: number[]) => xs.reduce((n, x) => n + ys.reduce((m, y) => m + (x > y ? 1 : x === y ? 0.5 : 0), 0), 0) / (xs.length * ys.length);

it("busy against off", async () => {
  const s = new PairLockScenario(suite);
  // A asks; B is busy with C; D has calls switched off.
  const [a, b, c, d] = await s.users(4) as [User, User, User, User];
  const [ab, bc, ad] = [await s.callEnabled(a, b), await s.callEnabled(b, c), await s.callEnabled(a, d)];
  const x = s.role("setup");
  await s.send(x, "PUT", "/v1/me/call-settings", d, { receiveCalls: false, quietHours: null });
  expect((await s.send(x, "POST", "/v1/calls", b, { friendshipId: bc })).statusCode).toBe(201);
  await suite.pool.query("UPDATE calls SET ring_expires_at = now() + interval '1 hour'");
  const ask = async (f: string) => {
    const from = performance.now();
    const r = await s.send(x, "POST", "/v1/calls", a, { friendshipId: f });
    const ms = performance.now() - from;
    expect(r.body).toBe('{"error":"receiving_off"}');
    return ms;
  };
  const seed = async (n: number, state: string) => {
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_' || $2 || md5(g::text), $2 || left(md5(g::text), 18), '2026-12-16', true FROM generate_series(1, $1 * 2) g`, [n, state.slice(0, 2)]);
    await suite.pool.query(`WITH f AS (INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'fshp_' || $2 || md5(g::text), least(p, r), greatest(p, r), now() FROM generate_series(1, $1::int) g,
        LATERAL (SELECT 'acct_' || $2 || md5(g::text) AS p, 'acct_' || $2 || md5((g + $1::int)::text) AS r) y RETURNING *)
      INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'call_' || md5(id), id, account_a, account_b, $3, now(), now() + interval '1 hour', now() FROM f`, [n, state.slice(0, 2), state]);
    await suite.pool.query("ANALYZE calls");
  };
  const measure = async (label: string, rounds: number) => {
    const busy: number[] = []; const off: number[] = [];
    for (let i = 0; i < 20; i++) { await ask(ab); await ask(ad); }
    for (let i = 0; i < rounds; i++) {
      if (i % 2) { busy.push(await ask(ab)); off.push(await ask(ad)); } else { off.push(await ask(ad)); busy.push(await ask(ab)); }
    }
    console.log(`${label}: busy p25/p50/p75 ${[0.25, 0.5, 0.75].map((p) => q(busy, p).toFixed(2)).join("/")} ms, off ${[0.25, 0.5, 0.75].map((p) => q(off, p).toFixed(2)).join("/")} ms, auc ${auc(busy, off).toFixed(3)}`);
  };
  await measure("1 live call", 300);
  await seed(1000, "accepted");
  await measure("1,001 live calls", 300);
  await seed(20_000, "ended");
  await measure("1,001 live and 20,000 ended", 300);
  const plan = await suite.pool.query(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT EXISTS (SELECT 1 FROM calls lc WHERE lc.state IN ('ringing','accepted') AND $1 IN (lc.caller, lc.callee))`, [d.accountId]);
  console.log(plan.rows.map((r) => r["QUERY PLAN"]).join("\n"));
  await s.finish();
}, 90_000);
