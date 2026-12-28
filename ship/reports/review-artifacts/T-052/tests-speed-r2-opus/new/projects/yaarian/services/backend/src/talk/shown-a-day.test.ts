// T-041 S6e2 (design sections 5, 11 and 12, test 6b): one person is shown at most 30 requests in 24 hours. That the asker
// cannot tell a request held for this from no answer is in facts.test.ts and reads.test.ts.
import { randomUUID } from "node:crypto";

import { TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { readConfig } from "../config.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { FACTS_SQL } from "./facts.js";
import { deleteOldTalkRequests } from "./retention.js";

it("shows 30 a day, and takes a setting from 1 to 1000", () => {
  const limit = (value?: string) =>
    readConfig({ DEPLOY_ENV: "test", TALK_SHOWN_PER_RECIPIENT_PER_DAY: value }).TALK_SHOWN_PER_RECIPIENT_PER_DAY;
  expect([limit(), limit("1"), limit("1000")]).toEqual([30, 1, 1000]);
  expect(() => limit("0")).toThrow();
  expect(() => limit("1001")).toThrow();
});

describe.skipIf(skipDbTests)("how many requests a person is shown in a day (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let scenarios = 0;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // A role whose name starts with `slow` waits, after its facts and before its row is written, for the test's key.
    await run(`CREATE FUNCTION test_park_ask() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN
        PERFORM pg_advisory_xact_lock(777, hashtext(current_schema())); END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER test_park_ask BEFORE INSERT ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park_ask()");
  }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }); });
  afterEach(async () => { await s.finish(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  // `count` requests of `from` to `to`, made `age` ago and, unless pending, ended then or `ended` ago.
  const rows = (from: User, to: User, count: number, over: { status?: string; held?: boolean; age?: string; ended?: string } = {}) => {
    const { status = "declined", held = false, age = "1 second", ended = age } = over;
    return run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) SELECT 'treq_' || replace(gen_random_uuid()::text, '-', ''), 'practice', $1, $2,
      'en', 'practice_short', $4::text, $5, gen_random_uuid()::text, now() - $6::interval,
      now() - $6::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() - $7::interval END
      FROM generate_series(1, $3::int)`, from.accountId, to.accountId, count, status, held, age, ended);
  };
  const ask = (from: User, to: User, role: Role = s.role("ask")) => s.send(role, "POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const isHeld = async (reply: Awaited<ReturnType<typeof ask>>) =>
    (await run("SELECT held FROM talk_requests WHERE id = $1", TalkRequest.parse(reply.json()).id)).rows[0]!.held as boolean;

  it("shows the 30th and holds the 31st, whatever became of the earlier ones", async () => {
    const [a, b, c, d] = await people(4);
    const statuses = ["accepted", "cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block",
      "withdrawn_closed", "withdrawn_staff", "withdrawn_switch"];
    for (const status of statuses) await rows(c!, b!, 3, { status });
    await rows(d!, b!, 1, { status: "pending" });
    await rows(c!, b!, 1);
    expect(await isHeld(await ask(a!, b!))).toBe(false); // the 30th
    await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE requester = $1", a!.accountId);
    expect(await isHeld(await ask(a!, b!))).toBe(true);
  });

  it.each([["held ones", { held: true }, false], ["ones made 24 hours ago, ended since", { age: "24 hours 1 minute", ended: "23 hours 59 minutes" }, false],
    ["ones of almost 24 hours ago", { age: "23 hours 59 minutes" }, true]] as const)("counts %s: %o %s", async (_, over, counts) => {
    const [a, b, c] = await people(3);
    await rows(c!, b!, 29);
    await rows(c!, b!, 1, over);
    await deleteOldTalkRequests(suite.pool, 24); // what S6f deletes by then changes nothing
    expect(await isHeld(await ask(a!, b!))).toBe(counts);
  });

  it("counts friends like anybody, and holds a friend's request too", async () => {
    const [friend, b, c] = await people(3);
    await s.befriend(friend!, b!);
    await rows(friend!, b!, 1);
    await rows(c!, b!, 29);
    expect(await isHeld(await ask(friend!, b!))).toBe(true);
  });

  it("counts by the account that is asked, not by its line", async () => {
    const [a, b, c, old] = await people(4);
    const line = randomUUID();
    await run(`UPDATE accounts SET status = 'closed', closed_at = now(), line_id = $2, install_hash = NULL, install_id = NULL
      WHERE id = $1`, old!.accountId, line);
    await run("UPDATE accounts SET line_id = $2 WHERE id = $1", b!.accountId, line);
    await rows(c!, old!, 30);
    expect(await isHeld(await ask(a!, b!))).toBe(false);
  });

  it("leaves the asker's own numbers as they are", async () => {
    const [a, b, c] = await people(3);
    await rows(c!, a!, 30); // what A was shown is A's business only
    await rows(c!, b!, 29);
    expect(await isHeld(await ask(a!, c!))).toBe(false);
    await run("DELETE FROM talk_requests WHERE requester = $1", a!.accountId);
    await rows(c!, b!, 1);
    // Held ones count for A's two a day to this person, as they did.
    await rows(a!, b!, 1, { held: true });
    expect(await isHeld(await ask(a!, b!))).toBe(true);
    await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE requester = $1 AND status = 'pending'",
      a!.accountId);
    expect((await ask(a!, b!)).json()).toEqual({ error: "person_limit" });
  });

  it("shows only one of two that ask at the same moment for the last place", async () => {
    const [a, b, c, d] = await people(4);
    await rows(d!, b!, 29);
    const holder = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(777, hashtext(current_schema()))"]);
    const [slow, other] = [s.role("slow"), s.role("other")];
    const first = await s.park(slow, () => ask(a!, b!, slow));
    const second = await s.park(other, () => ask(c!, b!, other));
    const waits = await run(`SELECT l.classid::int AS first, l.objid::int AS second FROM pg_locks l
      JOIN pg_stat_activity p USING (pid) WHERE NOT l.granted AND p.application_name = $1`, other.appName);
    const seq = (await run("SELECT lock_seq FROM accounts WHERE id = $1", b!.accountId)).rows[0]!.lock_seq as number;
    expect(waits.rows).toEqual([{ first: seq, second: 0 }]); // B's talk key
    await holder.release();
    expect([await isHeld(await first.promise), await isHeld(await second.promise)]).toEqual([false, true]);
  });

  it("has an index for the count", async () => {
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN; SET LOCAL enable_seqscan = off");
      const plan = await client.query(`EXPLAIN ${FACTS_SQL}`, ["a", "b", "c", "en", "d", "e"]);
      expect(JSON.stringify(plan.rows)).toContain("talk_requests_by_recipient");
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
