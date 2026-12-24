// The cases that facts.test.ts leaves out. Green at 3a834cb9; each turns red with the fault named beside it (faults.json).
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { readConfig } from "@src/config.js";
import { lineBlockedSql, one, shownSql, visibleProfileSql } from "@src/db.js";
import { decide, FACTS_SQL, readFacts, toFacts } from "@src/talk/facts.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s6a1a-opus-r1";
const LIMITS = readConfig({ NODE_ENV: "test" });
const hex = () => randomUUID().replaceAll("-", "");
let suite: any;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
beforeAll(async () => { suite = await isolatedDatabase(); await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'"); });
afterAll(async () => { await suite?.close(); });

type P = { id: string; tokenHash: string };
async function person(): Promise<P> {
  const id = `acct_${hex()}`;
  await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, email_confirmed_at)
    VALUES ($1, $2, '2026-12-16', true, true, now())`, id, id.slice(-20));
  const tokenHash = randomUUID();
  await run("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", tokenHash, id);
  return { id, tokenHash };
}
const request = (from: P, to: P, over: { status?: string; held?: boolean; age?: string } = {}) => {
  const { status = "pending", held = false, age = "1 second" } = over;
  return run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
    created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
    now() - $7::interval, now() - $7::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
  `treq_${hex()}`, from.id, to.id, status, held, randomUUID(), age);
};
const ask = (a: P, b: P) => ({ me: a.id, to: b.id, tokenHash: a.tokenHash, language: "en", promptId: "practice_short", idempotencyKey: randomUUID() });
const answer = async (a: P, b: P) => decide(await readFacts(suite.pool, ask(a, b) as any, LIMITS), LIMITS);
const bar = (who: P, kind: string, ends: string) =>
  run("INSERT INTO call_kind_restrictions VALUES ($1, $2, now() + $3::interval)", who.id, kind, ends);
const set = (who: P, sql: string) => run(`UPDATE accounts SET ${sql} WHERE id = $1`, who.id);
const shown = { kind: "shown" };
const held = { kind: "held" };

it("a bar with an end counts until then, and only for its kind (bar-never-ends, timed-bar-ignored, bar-of-any-kind)", async () => {
  const [a, b, c, d] = [await person(), await person(), await person(), await person()];
  await bar(b, "practice", "-1 hour");
  await bar(c, "practice", "1 hour");
  await bar(d, "open", "1 hour");
  expect([await answer(a, b), await answer(a, c), await answer(a, d)]).toEqual([shown, held, shown]);
});

it("five open visible ones: held, overdue and ended ones do not count (five-count-held, -overdue, -ended)", async () => {
  const b = await person();
  for (let i = 0; i < 4; i += 1) await request(await person(), b);
  expect(await answer(await person(), b)).toEqual(shown);
  await request(await person(), b, { held: true });
  expect(await answer(await person(), b), "one held").toEqual(shown);
  await request(await person(), b, { age: "2 minutes" });
  expect(await answer(await person(), b), "one overdue").toEqual(shown);
  await request(await person(), b, { status: "cancelled" });
  expect(await answer(await person(), b), "one ended").toEqual(shown);
  await request(await person(), b);
  expect(await answer(await person(), b)).toEqual(held);
});

it("every ending without a call counts (day-count-skips-withdrawn)", async () => {
  for (const status of ["withdrawn_call", "withdrawn_block", "withdrawn_closed", "withdrawn_staff", "withdrawn_switch"]) {
    const [a, b] = [await person(), await person()];
    await request(a, b, { status });
    await request(a, b, { status });
    expect(await answer(a, b), status).toMatchObject({ code: "person_limit" });
  }
});

it("the other person's overdue request is no conflict (asked-by-them-overdue)", async () => {
  const [a, b] = [await person(), await person()];
  await request(b, a, { age: "2 minutes" });
  expect(await answer(a, b)).toEqual(shown);
});

it("a sign-in that has run out, and one of an account that is not active: 401 (session-never-ends, inactive-asker-signed-in)", async () => {
  const [a, b, c] = [await person(), await person(), await person()];
  await run("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE account_id = $1", a.id);
  await set(c, "status = 'suspended'");
  expect([await answer(a, b), await answer(c, b)]).toEqual([{ kind: "refuse", code: "unauthorized" }, { kind: "refuse", code: "unauthorized" }]);
});

it("the log names the real reason (blocks-, line-block-, asked-status-, asked-adult-, asker-adult-forgotten)", async () => {
  const code = async (arrange: (a: P, b: P) => Promise<unknown>) => {
    const [a, b] = [await person(), await person()];
    await arrange(a, b);
    return (await answer(a, b) as any).logCode;
  };
  expect({
    block: await code((a, b) => run("INSERT INTO blocks VALUES ($1, $2)", b.id, a.id)),
    lineBlock: await code(async (a, b) => {
      const [old, line] = [await person(), randomUUID()];
      await run("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = $2 WHERE id = $1", old.id, line);
      await run("UPDATE accounts SET line_id = $2 WHERE id = $1", a.id, line);
      await run("INSERT INTO blocks VALUES ($1, $2)", b.id, old.id);
    }),
    status: await code((_, b) => set(b, "status = 'suspended'")),
    minor: await code((_, b) => set(b, "declared_adult = false")),
    ownMinor: await code((a) => set(a, "declared_adult = false")),
  }).toEqual({ block: "blocked", lineBlock: "blocked", status: "suspended", minor: "not_adult", ownMinor: "not_adult" });
});

it("quiet hours go by the minute, not the hour (quiet-hours-minute)", async () => {
  const [a, b] = [await person(), await person()];
  await set(b, "quiet_hours = '{\"startUtcMinute\":600,\"endUtcMinute\":615}'");
  const at = async (time: string) => toFacts((await suite.pool.query(FACTS_SQL.replace("clock_timestamp()", `'${time}'::timestamptz`),
    [a.id, b.id, a.tokenHash, "en", "practice_short", randomUUID()])).rows[0], LIMITS).pair.calleeInQuietHours;
  expect([await at("2026-12-24 10:14:59+00"), await at("2026-12-24 10:30:00+00")]).toEqual([true, false]);
});

// Cost and plan; skipped in the runs with a fault.
it.skipIf(process.env.FAULT)("many ended calls, and the plan of discovery before and after the move", async () => {
  await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set)
    SELECT 'acct_' || md5(n::text), 'x' || left(md5(n::text), 18), '2026-12-16', true, true FROM generate_series(1, 4000) n`);
  await run("INSERT INTO sessions SELECT md5('s' || n), 'acct_' || md5(n::text), now() + interval '1 day' FROM generate_series(1, 4000) n");
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
    SELECT 'treq_' || md5(n::text), 'practice', 'acct_' || md5((n % 1900 + 1)::text), 'acct_' || md5((n % 1900 + 2001)::text), 'en', 'practice_short', 'accepted',
      gen_random_uuid()::text, now() - interval '3 days', now() - interval '3 days' + interval '1 minute', now() - interval '3 days' + interval '1 second'
    FROM generate_series(1, 8000) n`);
  await run(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest, ended_at, end_kind)
    SELECT 'call_' || md5(n::text), 'practice', 'treq_' || md5(n::text), 'acct_' || md5((n % 1900 + 1)::text), 'acct_' || md5((n % 1900 + 2001)::text),
      CASE WHEN n <= 20 THEN 'accepted' ELSE 'ended' END, now() - interval '3 days', now() - interval '3 days', now() - interval '3 days' + interval '30 minutes',
      CASE WHEN n <= 20 THEN repeat('a', 64) END, CASE WHEN n > 20 THEN now() - interval '2 days' END, CASE WHEN n > 20 THEN 'hangup' END
    FROM generate_series(1, 8000) n`);
  await run("ANALYZE");
  const [a, b] = [await person(), await person()];
  const plan = (await run(`EXPLAIN (ANALYZE) ${FACTS_SQL}`, a.id, b.id, a.tokenHash, "en", "practice_short", randomUUID())).rows.map((r: any) => r["QUERY PLAN"]);
  const old = `status = 'active' AND declared_adult AND profile_set AND NOT EXISTS (SELECT 1 FROM blocks WHERE
    (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))
    AND NOT ${lineBlockedSql("$1", "accounts.id")} AND ${shownSql("$1", "accounts.id")}`;
  const discovery = async (rule: string) => (await run(`EXPLAIN SELECT id FROM accounts WHERE id <> $1 AND ${rule} ORDER BY id COLLATE "C" LIMIT 21`, a.id))
    .rows.map((r: any) => r["QUERY PLAN"]).join("\n");
  const [before, after] = [await discovery(old), await discovery(visibleProfileSql("$1", "accounts"))];
  writeFileSync(`${OUT}/plan-calls.txt`, [...plan.filter((line: string) => /on calls|Rows Removed|Time/.test(line)),
    `discovery plan the same: ${before === after}`].join("\n"));
  expect(after).toBe(before);
});
