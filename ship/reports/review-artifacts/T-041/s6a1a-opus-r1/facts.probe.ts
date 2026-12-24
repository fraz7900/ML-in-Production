// Reviewer's probe for T-041 S6a1a at 3a834cb9. Own schema (isolatedDatabase).
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { readConfig } from "@src/config.js";
import { lineBlockedSql, one, shownSql, visibleProfileSql } from "@src/db.js";
import { decide, FACTS_SQL, readFacts, toFacts } from "@src/talk/facts.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

const OUT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s6a1a-opus-r1";
const LIMITS = readConfig({ NODE_ENV: "test" });
const hex = () => randomUUID().replaceAll("-", "");
// The text of 0efef14e, profiles.ts:17-19 and :59.
const OLD_VISIBLE = `status = 'active' AND declared_adult AND profile_set AND NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))
  AND NOT ${lineBlockedSql("$1", "accounts.id")} AND ${shownSql("$1", "accounts.id")}`;

let suite: any;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
beforeAll(async () => { suite = await isolatedDatabase(); await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'"); });
afterAll(async () => { await suite?.close(); });

type P = { id: string; tokenHash: string };
async function person(signedIn = true): Promise<P> {
  const id = `acct_${hex()}`;
  await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, email_confirmed_at)
    VALUES ($1, $2, '2026-12-16', true, true, now())`, id, id.slice(-20));
  const tokenHash = randomUUID();
  if (signedIn) await run("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", tokenHash, id);
  return { id, tokenHash };
}
async function replaced(living: P): Promise<P> {
  const old = await person(false);
  const line = randomUUID();
  await run("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = $2 WHERE id = $1", old.id, line);
  await run("UPDATE accounts SET line_id = $2 WHERE id = $1", living.id, line);
  return old;
}
const block = (x: P, y: P) => run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", x.id, y.id);
async function request(from: P, to: P, created: string, over: { status?: string; held?: boolean } = {}) {
  const { status = "pending", held = false } = over;
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
    created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
    $7::timestamptz, $7::timestamptz + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN $7::timestamptz + interval '1 second' END)`,
  `treq_${hex()}`, from.id, to.id, status, held, randomUUID(), created);
}
const nowText = async () => (await one<any>(suite.pool, "SELECT clock_timestamp()::text AS n"))!.n as string;
const ago = async (interval: string) => (await one<any>(suite.pool, "SELECT (clock_timestamp() - $1::interval)::text AS n", [interval]))!.n as string;
const ask = (a: P, b: P) => ({ me: a.id, to: b.id, tokenHash: a.tokenHash, language: "en", promptId: "practice_short", idempotencyKey: randomUUID() });
const facts = (a: P, b: P) => readFacts(suite.pool, ask(a, b) as any, LIMITS);
const answer = async (a: P, b: P) => decide(await facts(a, b), LIMITS);
// The same statement with a time of our own.
async function factsAt(a: P, b: P, time: string) {
  const { rows } = await suite.pool.query(FACTS_SQL.replace("clock_timestamp()", `'${time}'::timestamptz`),
    [a.id, b.id, a.tokenHash, "en", "practice_short", randomUUID()]);
  expect(rows).toHaveLength(1);
  return toFacts(rows[0], LIMITS);
}

// A small generator, so that a failing case can be made again.
let seed = Number(process.env.SEED ?? 7);
const chance = (p: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 < p; };

it("random combinations: what A is told depends only on the profile and its language", async () => {
  const tally: Record<string, number> = {};
  const byView: Record<string, Set<string>> = {};
  for (let i = 0; i < 500; i += 1) {
    const [a, b] = [await person(), await person(!chance(0.15))];
    const did: string[] = [];
    const maybe = async (p: number, name: string, act: () => Promise<unknown>) => { if (chance(p)) { did.push(name); await act(); } };
    const set = (sql: string) => run(`UPDATE accounts SET ${sql} WHERE id = $1`, b.id);
    let noLanguage = false; let hidden = false;
    await maybe(0.05, "suspended", () => set("status = 'suspended'"));
    await maybe(0.05, "minor", () => set("declared_adult = false"));
    await maybe(0.05, "no profile", () => set("profile_set = false"));
    await maybe(0.1, "language", () => { noLanguage = true; return set("languages = '{ur}'"); });
    await maybe(0.1, "receiving off", () => { hidden = true; return set("receive_calls = false"); });
    await maybe(0.1, "email", () => { hidden = true; return set("email_confirmed_at = NULL"); });
    await maybe(0.1, "quiet", () => { hidden = true; return set("quiet_hours = '{\"startUtcMinute\":0,\"endUtcMinute\":1439}'"); });
    await maybe(0.1, "barred", () => { hidden = true; return run("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', now() + interval '1 hour')", b.id); });
    await maybe(0.1, "bar over", () => run("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', now() - interval '1 hour') ON CONFLICT DO NOTHING", b.id));
    await maybe(0.1, "barred from open only", () => run("INSERT INTO call_kind_restrictions VALUES ($1, 'open', NULL)", b.id));
    await maybe(0.1, "in a call", async () => { hidden = true; await seedPracticeCall(suite.pool, (await person()).id, b.id); });
    await maybe(0.1, "five", async () => { hidden = true; for (let n = 0; n < 5; n += 1) await request(await person(), b, await nowText()); });
    await maybe(0.05, "A blocks B", () => block(a, b));
    await maybe(0.05, "B blocks A", () => block(b, a));
    if (chance(0.25)) {
      const oldA = await replaced(a);
      await maybe(0.5, "B blocks old A", () => block(b, oldA));
      await maybe(0.2, "old A blocked B", () => block(oldA, b));
    }
    if (chance(0.25)) {
      const oldB = await replaced(b);
      await maybe(0.6, "A blocks old B", () => block(a, oldB));
      await maybe(0.2, "old B blocked A", () => block(oldB, a));
    }
    const link = chance(0.4);
    if (link && chance(0.4)) {
      did.push("friends");
      const [x, y] = [a.id, b.id].sort();
      await run("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())", `fshp_${hex()}`, x, y);
    } else if (link) {
      const [from, to] = chance(0.5) ? [a, b] : [b, a];
      const [held, over] = [chance(0.4), chance(0.2)];
      did.push(`friend request ${from === a ? "A to B" : "B to A"}${held ? " held" : ""}${over ? " over" : ""}`);
      const columns = (await run("SELECT column_name FROM information_schema.columns WHERE table_name = 'friend_requests' AND table_schema = current_schema()"))
        .rows.map((r: any) => r.column_name);
      const values: Record<string, unknown> = { id: `freq_${hex()}`, sender: from.id, recipient: to.id, status: "pending", held,
        intro_prompt_id: "practice_together", created_at: await ago("2 days"), expires_at: await ago(over ? "1 day" : "-1 day") };
      const used = columns.filter((c: string) => c in values);
      await run(`INSERT INTO friend_requests (${used.join(",")}) VALUES (${used.map((_: string, n: number) => `$${n + 1}`).join(",")})`,
        ...used.map((c: string) => values[c]));
    }
    const label = did.join(" + ");
    const old = Boolean(await one(suite.pool, `SELECT 1 FROM accounts WHERE id = $2 AND ${OLD_VISIBLE}`, [a.id, b.id]));
    const moved = Boolean(await one(suite.pool, `SELECT 1 FROM accounts WHERE id = $2 AND ${visibleProfileSql("$1", "accounts")}`, [a.id, b.id]));
    expect(moved, `moved rule: ${label}`).toBe(old);
    const read = await facts(a, b);
    expect(read.pair.otherReachable, `reachable: ${label}`).toBe(old);
    const result: any = decide(read, LIMITS);
    const heldByLine = Boolean(await one(suite.pool, `SELECT 1 WHERE ${lineBlockedSql("$1", "$2")}`, [b.id, a.id]));
    const expected = !old || noLanguage ? "not_available" : hidden || heldByLine ? "held" : "shown";
    expect(result.code ?? result.kind, `${label} ${JSON.stringify(result)}`).toBe(expected);
    const view = `profile ${old ? "seen" : "404"}, language ${old ? !noLanguage : "-"}`;
    (byView[view] ??= new Set()).add(result.kind === "refuse" ? `409 ${result.code}` : "201");
    tally[expected] = (tally[expected] ?? 0) + 1;
  }
  const views = Object.fromEntries(Object.entries(byView).map(([k, v]) => [k, [...v]]));
  for (const replies of Object.values(views)) expect(replies).toHaveLength(1);
  writeFileSync(`${OUT}/random.json`, JSON.stringify({ seed: process.env.SEED ?? 7, tally, views }, null, 1));
});

it("nobody there, a closed old account, and the old account of B asked by its id", async () => {
  const a = await person();
  const b = await person();
  const oldB = await replaced(b);
  const texts = [];
  for (const to of [{ id: `acct_${hex()}`, tokenHash: "" }, oldB]) {
    const { logCode: _log, ...reply } = await answer(a, to) as any;
    texts.push(reply);
  }
  expect(texts).toEqual([{ kind: "refuse", code: "not_available" }, { kind: "refuse", code: "not_available" }]);
});

it("edges of 24 hours, to the microsecond, and the end of a request", async () => {
  const [a, b] = [await person(), await person()];
  const now = await nowText();
  const at = async (offset: string) => (await one<any>(suite.pool, "SELECT ($1::timestamptz + $2::interval)::text AS n", [now, offset]))!.n;
  await request(a, b, await at("-24 hours"), { status: "expired" });
  expect((await factsAt(a, b, now)).own).toMatchObject({ today: 0, toThem: 0 });
  await request(a, b, await at("-24 hours 1 microsecond"), { status: "expired" }); // 24 h less 1 microsecond ago
  const before = (await factsAt(a, b, now)).own;
  await request(a, b, await at("-23 hours -59 minutes -59.999999 seconds"), { status: "expired" });
  const after = (await factsAt(a, b, now)).own;
  // Pending, overdue at exactly this moment: no longer open, still counted.
  const c = await person();
  await request(c, b, await at("-1 minute"));
  const over = await factsAt(c, b, now);
  const early = await factsAt(c, b, await at("-1 microsecond"));
  expect([over.own.openRequest, early.own.openRequest, over.own.today, over.own.toThem]).toEqual([false, true, 1, 1]);
  writeFileSync(`${OUT}/edges.json`, JSON.stringify({ before, after }, null, 1));
  expect(after.today).toBe(before.today + 1);
});

it("every ending counts, and B's own line does not", async () => {
  for (const status of ["cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block", "withdrawn_closed", "withdrawn_staff", "withdrawn_switch"]) {
    for (const held of [false, true]) {
      const [a, b] = [await person(), await person()];
      const oldB = await replaced(b);
      await request(a, b, await ago("1 hour"), { status, held });
      await request(a, oldB, await ago("2 hours"), { status, held });
      expect((await facts(a, b)).own, `${status} ${held}`).toMatchObject({ today: 2, toThem: 1 });
    }
  }
  const [a, b] = [await person(), await person()];
  await request(a, b, await ago("1 hour"), { status: "accepted" });
  expect((await facts(a, b)).own).toMatchObject({ today: 1, toThem: 0 });
});

it("five open visible ones: 4 is shown, 5 is held; held and overdue ones do not count", async () => {
  const b = await person();
  for (let n = 0; n < 6; n += 1) await request(await person(), b, await nowText(), { held: true });
  for (let n = 0; n < 6; n += 1) await request(await person(), b, await ago("2 minutes"));
  for (let n = 0; n < 4; n += 1) await request(await person(), b, await nowText());
  expect(await answer(await person(), b)).toEqual({ kind: "shown" });
  await request(await person(), b, await nowText());
  expect(await answer(await person(), b)).toEqual({ kind: "held" });
});

it("costs little with many rows", async () => {
  await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, email_confirmed_at)
    SELECT 'acct_' || md5(n::text), 'x' || left(md5(n::text), 18), '2026-12-16', true, true, now() FROM generate_series(1, 9000) n`);
  await run(`INSERT INTO sessions SELECT md5('s' || n), 'acct_' || md5(n::text), now() + interval '1 day' FROM generate_series(1, 9000) n`);
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key, created_at, expires_at, closed_at)
    SELECT 'treq_' || md5(n::text), 'practice', 'acct_' || md5((n % 900 + 1)::text), 'acct_' || md5((n % 1000 + 6000)::text), 'en', 'practice_short', 'expired',
      n % 3 = 0, gen_random_uuid()::text, now() - n * interval '3 seconds' - interval '2 minutes', now() - n * interval '3 seconds' - interval '1 minute', now()
    FROM generate_series(1, 9000) n`);
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key, created_at, expires_at)
    SELECT 'treq_' || md5('p' || n), 'practice', 'acct_' || md5((n + 10)::text), 'acct_' || md5((n % 300 + 8000)::text), 'en', 'practice_short', 'pending',
      false, gen_random_uuid()::text, now(), now() + interval '1 minute' FROM generate_series(1, 2500) n`);
  await run(`INSERT INTO blocks (blocker, target) SELECT 'acct_' || md5(n::text), 'acct_' || md5((n + 7000)::text) FROM generate_series(1, 1000) n`);
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
    SELECT 'treq_' || md5('c' || n), 'practice', 'acct_' || md5((n * 2 + 3000)::text), 'acct_' || md5((n * 2 + 3001)::text), 'en', 'practice_short', 'accepted',
      gen_random_uuid()::text, now() - interval '3 minutes', now() - interval '1 minute', now() - interval '2 minutes' FROM generate_series(1, 1000) n`);
  await run(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest)
    SELECT 'call_' || md5(n::text), 'practice', 'treq_' || md5('c' || n), 'acct_' || md5((n * 2 + 3000)::text), 'acct_' || md5((n * 2 + 3001)::text), 'accepted',
      now() - interval '2 minutes', now() - interval '2 minutes', now() + interval '20 minutes', repeat('a', 64) FROM generate_series(1, 1000) n`);
  await run("ANALYZE");
  const id = (await one<any>(suite.pool, "SELECT md5('1') AS a, md5('6001') AS b, md5('s1') AS t"))!;
  const args = [`acct_${id.a}`, `acct_${id.b}`, id.t, "en", "practice_short", randomUUID()];
  const plan = (await suite.pool.query(`EXPLAIN (ANALYZE, BUFFERS) ${FACTS_SQL}`, args)).rows.map((r: any) => r["QUERY PLAN"]);
  const started = performance.now();
  for (let n = 0; n < 200; n += 1) await suite.pool.query(FACTS_SQL, args);
  const each = (performance.now() - started) / 200;
  const row = (await suite.pool.query(FACTS_SQL, args)).rows[0];
  writeFileSync(`${OUT}/plan.txt`, `${plan.join("\n")}\n\nmean of 200: ${each.toFixed(2)} ms\n${JSON.stringify(row)}\n`);
});
