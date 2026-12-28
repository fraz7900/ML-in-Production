// T-041 S6a1a (design sections 3 and 5, tests 1b and 6): the facts about two people and what the server makes of them.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { readConfig } from "../config.js";
import { one } from "../db.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { decide, FACTS, FACTS_SQL, judgePair, readFacts, toFacts, type Ask, type Facts } from "./facts.js";

const LIMITS = readConfig({ NODE_ENV: "test" });
const GOOD = Object.fromEntries(Object.entries(FACTS).map(([name, { good }]) => [name, good])) as unknown as Facts["pair"];
const names = Object.keys(FACTS) as (keyof typeof FACTS)[];

// The order in which the server's log names a reason; the server's own facts hold a request without a refusal.
const LOGGED = [
  ["kindEnabled", "kind_disabled"], ["blockedEitherWay", "blocked"], ["eitherSuspended", "suspended"],
  ["eitherRestricted", "restricted"], ["callerDeclaredAdult", "not_adult"], ["calleeDeclaredAdult", "not_adult"],
  ["bothEmailConfirmed", "email_not_confirmed"], ["otherReachable", "not_reachable"], ["languageShared", "language_not_shared"],
  ["withinLimits", "over_limit"], ["eitherInLiveCall", "busy"],
] as const;
const SEEN = ["kindEnabled", "blockedEitherWay", "eitherSuspended", "callerDeclaredAdult", "calleeDeclaredAdult",
  "otherReachable", "languageShared"];

describe("the decision about two people", () => {
  it("shows a request when every fact is good", () => expect(judgePair(GOOD)).toEqual({ kind: "shown" }));

  it("tells the asker only what they can see, for every pair of reasons", () => {
    for (const first of names) {
      for (const second of names) {
        const pair = { ...GOOD, [first]: !FACTS[first].good, [second]: !FACTS[second].good };
        const real = LOGGED.find(([name]) => name === first || name === second)?.[1];
        const seen = SEEN.includes(first) || SEEN.includes(second);
        expect(judgePair(pair), `${first} + ${second}`)
          .toEqual(seen ? { kind: "refuse", code: "not_available", logCode: real } : { kind: "held" });
      }
    }
  });
});

describe.skipIf(skipDbTests)("the facts in the database (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'"));

  async function person(signedIn = true) {
    const id: string = newOpaqueId("acct");
    await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult, profile_set, email_confirmed_at)
      VALUES ($1, $2, '2026-12-16', true, true, now())`, id, id.slice(-20));
    const tokenHash: string = randomUUID();
    if (signedIn) await run("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", tokenHash, id);
    return { id, tokenHash };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  const askOf = (a: Person, b: Person, over: Partial<Ask> = {}): Ask => ({ me: a.id, to: b.id, tokenHash: a.tokenHash,
    language: "en", promptId: "practice_short", idempotencyKey: randomUUID(), ...over });
  const answer = async (a: Person, b: Person, over: Partial<Ask> = {}) =>
    decide(await readFacts(suite.pool, askOf(a, b, over), LIMITS), LIMITS);
  async function request(from: Person, to: Person, over: { status?: string; held?: boolean; age?: string; key?: string } = {}) {
    const { status = "pending", held = false, age = "1 second", key = randomUUID() } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now() - $7::interval, now() - $7::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
    id, from.id, to.id, status, held, key, age);
    return id;
  }
  const block = (by: Person, target: Person) => run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", by.id, target.id);
  const set = (who: Person, assignment: string) => run(`UPDATE accounts SET ${assignment} WHERE id = $1`, who.id);
  const friends = (x: Person, y: Person) => run("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
    newOpaqueId("fshp"), ...[x.id, y.id].sort());
  const bar = (who: Person, until: string | null = null) => run(
    "INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, 'practice', $2)", who.id, until);
  const close = (who: Person, line: string = randomUUID()) =>
    run("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = $2 WHERE id = $1", who.id, line);
  // `old` becomes the closed account before `living` on one line.
  async function replaced(living: Person) {
    const old = await person(false);
    const line = randomUUID();
    await close(old, line);
    await run("UPDATE accounts SET line_id = $2 WHERE id = $1", living.id, line);
    return old;
  }
  async function busy(who: Person) {
    await seedPracticeCall(suite.pool, (await person()).id, who.id);
  }

  // Design section 3: the reasons that the asker cannot see.
  const HIDDEN: [string, (a: Person, b: Person) => Promise<unknown>][] = [
    ["B is in a call", (_, b) => busy(b)],
    ["B was shown thirty requests today", async (_, b) => {
      const other = await person();
      for (let i = 0; i < 30; i += 1) await request(other, b, { status: "declined" });
    }],
    ["B is being rung", async (_, b) => {
      const caller = await person();
      const [x, y] = [caller.id, b.id].sort();
      const friendship = newOpaqueId("fshp");
      await run("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())", friendship, x, y);
      await run(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
        VALUES ($1, $2, $3, $4, now(), now() + interval '1 minute')`, newOpaqueId("call"), friendship, caller.id, b.id);
    }],
    ["B does not receive calls", (_, b) => set(b, "receive_calls = false")],
    ["B takes no practice requests", (_, b) => set(b, "practice_requests = false")],
    ["B has quiet hours", (_, b) => set(b, `quiet_hours = jsonb_build_object('startUtcMinute', (extract(hour from now() at time zone 'UTC') * 60)::int,
        'endUtcMinute', ((extract(hour from now() at time zone 'UTC') * 60)::int + 120) % 1440)`)],
    ["B is barred", (_, b) => bar(b)],
    ["B has no confirmed email", (_, b) => set(b, "email_confirmed_at = NULL")],
    ["B has five open requests", async (_, b) => { for (let i = 0; i < 5; i += 1) await request(await person(), b); }],
    ["A blocked B's old, closed account", async (a, b) => block(a, await replaced(b))],
  ];
  // The reasons that the asker can see.
  const VISIBLE: [string, (a: Person, b: Person) => Promise<unknown>][] = [
    ["B blocked A's old, closed account", async (a, b) => block(b, await replaced(a))],
    ["B blocked A", (a, b) => block(b, a)],
    ["A blocked B", (a, b) => block(a, b)],
    ["B is closed", (_, b) => close(b)],
    ["B is suspended", (_, b) => set(b, "status = 'suspended'")],
    ["B is banned", (_, b) => set(b, "status = 'banned'")],
    ["B is not an adult", (_, b) => set(b, "declared_adult = false")],
    ["B has no saved profile", (_, b) => set(b, "profile_set = false")],
    ["B has no sign-in", (_, b) => run("DELETE FROM sessions WHERE account_id = $1", b.id)],
    ["B does not have the language", (_, b) => set(b, "languages = '{ur}'")],
  ];

  it("shows the request of a stranger to a stranger with nothing in the way", async () => {
    expect(await answer(await person(), await person())).toEqual({ kind: "shown" });
  });

  it.each(HIDDEN)("holds a request: %s", async (_, arrange) => {
    const [a, b] = [await person(), await person()];
    await arrange(a, b);
    expect(await answer(a, b)).toEqual({ kind: "held" });
  });

  it.each(VISIBLE)("says not_available, also with every hidden reason: %s", async (name, arrange) => {
    const [a, b] = [await person(), await person()];
    await arrange(a, b);
    // As the profile's 404: only the language is read off a profile that the asker can see.
    expect((await readFacts(suite.pool, askOf(a, b), LIMITS)).pair.otherReachable).toBe(name === "B does not have the language");
    expect(await answer(a, b)).toMatchObject({ kind: "refuse", code: "not_available" });
    await set(b, "receive_calls = false, email_confirmed_at = NULL");
    await bar(b);
    expect(await answer(a, b)).toMatchObject({ kind: "refuse", code: "not_available" });
  });

  it("says not_available for a person who does not exist, and logs that nobody is there", async () => {
    const a = await person();
    expect(await answer(a, { id: newOpaqueId("acct"), tokenHash: "" }))
      .toEqual({ kind: "refuse", code: "not_available", logCode: "not_reachable" });
  });

  it("shows a friend's request to a friend without a sign-in, and lets an old block between friends be", async () => {
    const [a, b] = [await person(), await person(false)];
    await friends(a, b);
    expect(await answer(a, b)).toEqual({ kind: "shown" });
    await block(b, await replaced(a));
    expect(await answer(a, b)).toEqual({ kind: "shown" });
  });

  it("decides the asker's own reasons first, in their order", async () => {
    const [a, b] = [await person(), await person()];
    await set(b, "status = 'suspended'");
    const says = async (code: string, logCode?: string, over?: Partial<Ask>) =>
      expect(await answer(a, b, over)).toEqual({ kind: "refuse", code, ...(logCode && { logCode }) });
    await request(a, await person());
    await says("conflict", "over_limit");
    await busy(a);
    await says("conflict", "busy");
    await says("invalid_request", undefined, { language: "ur" });
    await set(a, "profile_set = false");
    await says("invalid_request");
    await set(a, "email_confirmed_at = NULL");
    await says("email_not_confirmed", "email_not_confirmed");
    await bar(a);
    await says("practice_off", "restricted");
    await run("UPDATE call_kind_switches SET enabled = false");
    await says("practice_off", "kind_disabled");
    await says("unauthorized", undefined, { tokenHash: "none" });
  });

  it("counts a visible open request of the other person, not a held or an overdue one", async () => {
    const [a, b] = [await person(), await person()];
    await request(b, a, { held: true });
    expect(await answer(a, b)).toEqual({ kind: "shown" });
    await request(await person(), b, { held: true });
    await request(a, b, { age: "2 minutes" }); // overdue, not yet ended: no longer open
    expect(await answer(a, b)).toEqual({ kind: "shown" });
    const [c, d] = [await person(), await person()];
    await request(d, c);
    expect(await answer(c, d)).toMatchObject({ code: "conflict" });
  });

  it("repeats the request of a key before any other reason; another choice is a conflict", async () => {
    const [a, b] = [await person(), await person()];
    const key = randomUUID();
    const id = await request(a, b, { key });
    await block(b, a);
    expect(await answer(a, b, { idempotencyKey: key.toUpperCase() })).toEqual({ kind: "repeat", requestId: id });
    for (const over of [{ to: (await person()).id }, { language: "ur" }, { promptId: "practice_beginner" }]) {
      expect(await answer(a, b, { idempotencyKey: key, ...over })).toEqual({ kind: "refuse", code: "conflict" });
    }
  });

  it("allows 20 requests in 24 hours, held and cancelled ones counted, over the whole line", async () => {
    const [a, b] = [await person(), await person()];
    const old = await replaced(a);
    for (let i = 0; i < 19; i += 1) {
      await request(i < 10 ? old : a, await person(), { status: i % 2 ? "cancelled" : "expired", held: i % 3 === 0 });
    }
    await request(a, await person(), { status: "expired", age: "25 hours" });
    expect(await answer(a, b)).toEqual({ kind: "shown" });
    await request(a, await person(), { status: "accepted" });
    expect(await answer(a, b)).toEqual({ kind: "refuse", code: "day_limit", logCode: "over_limit" });
  });

  it.each([["well", async () => {}], ["blocked", (a: Person, b: Person) => block(b, a)],
    ["closed", (_: Person, b: Person) => close(b)]] as const)(
    "allows 2 to one person without a call, with the same word when that person is %s", async (_, arrange) => {
      const [a, b] = [await person(), await person()];
      await request(a, b, { status: "accepted" });
      await request(await replaced(a), b, { status: "declined" });
      expect(await answer(a, b)).toEqual({ kind: "shown" });
      await request(a, b, { status: "cancelled", held: true });
      await arrange(a, b);
      expect(await answer(a, b)).toEqual({ kind: "refuse", code: "person_limit", logCode: "over_limit" });
    });

  it("gives no 429 on the new account of the person asked", async () => {
    const [a, b] = [await person(), await person()];
    const old = await replaced(b);
    for (let i = 0; i < 2; i += 1) await request(a, old, { status: "declined" });
    expect(await answer(a, b)).toEqual({ kind: "shown" });
  });

  // F-T-041-1901 to 1903: the reviewer's cases for what no test held.
  it("counts a bar with an end until then, and only for its kind", async () => {
    const [a, b, c, d] = [await person(), await person(), await person(), await person()];
    const hour = 3_600_000;
    await bar(b, new Date(Date.now() - hour).toISOString());
    await bar(c, new Date(Date.now() + hour).toISOString());
    await run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'open')", d.id);
    expect([await answer(a, b), await answer(a, c), await answer(a, d)])
      .toEqual([{ kind: "shown" }, { kind: "held" }, { kind: "shown" }]);
  });

  it("does not count held, overdue or ended requests among the five open ones", async () => {
    const b = await person();
    for (let i = 0; i < 4; i += 1) await request(await person(), b);
    for (const over of [{ held: true }, { age: "2 minutes" }, { status: "cancelled" }]) {
      await request(await person(), b, over);
      expect(await answer(await person(), b), JSON.stringify(over)).toEqual({ kind: "shown" });
    }
    await request(await person(), b);
    expect(await answer(await person(), b)).toEqual({ kind: "held" });
  });

  it.each(["withdrawn_call", "withdrawn_block", "withdrawn_closed", "withdrawn_staff", "withdrawn_switch"])(
    "counts a request that ended as %s", async (status) => {
      const [a, b] = [await person(), await person()];
      await request(a, b, { status });
      await request(a, b, { status });
      expect(await answer(a, b)).toMatchObject({ code: "person_limit" });
    });

  it("is not held up by the other person's overdue request", async () => {
    const [a, b] = [await person(), await person()];
    await request(b, a, { age: "2 minutes" });
    expect(await answer(a, b)).toEqual({ kind: "shown" });
  });

  it("refuses a sign-in that has run out, and one of an account that is not active", async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    await run("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE account_id = $1", a.id);
    await set(c, "status = 'suspended'");
    const unauthorized = { kind: "refuse", code: "unauthorized" };
    expect([await answer(a, b), await answer(c, b)]).toEqual([unauthorized, unauthorized]);
  });

  it.each([
    ["a block", "blocked", (a: Person, b: Person) => block(b, a)],
    ["a block of the old account", "blocked", async (a: Person, b: Person) => block(b, await replaced(a))],
    ["a suspended person", "suspended", (_: Person, b: Person) => set(b, "status = 'suspended'")],
    ["a person who is no adult", "not_adult", (_: Person, b: Person) => set(b, "declared_adult = false")],
    ["an asker who is no adult", "not_adult", (a: Person) => set(a, "declared_adult = false")],
  ] as const)("logs the real reason for %s", async (_, logCode, arrange) => {
    const [a, b] = [await person(), await person()];
    await arrange(a, b);
    expect(await answer(a, b)).toMatchObject({ logCode });
  });

  it("reads quiet hours by the minute", async () => {
    const [a, b] = [await person(), await person()];
    await set(b, `quiet_hours = '{"startUtcMinute":600,"endUtcMinute":615}'`);
    const at = async (time: string) => {
      const sql = FACTS_SQL.replace("clock_timestamp()", `'${time}'::timestamptz`);
      const row = await one(suite.pool, sql, [a.id, b.id, a.tokenHash, "en", "practice_short", randomUUID()]);
      return toFacts(row, LIMITS).pair.calleeInQuietHours;
    };
    expect([await at("2026-12-24 10:14:59+00"), await at("2026-12-24 10:30:00+00")]).toEqual([true, false]);
  });

  it("notices a fact that the statement leaves out", async () => {
    const [a, b] = [await person(), await person()];
    const ask = askOf(a, b);
    const row = (await one<Record<string, unknown>>(suite.pool, FACTS_SQL,
      [ask.me, ask.to, ask.tokenHash, ask.language, ask.promptId, ask.idempotencyKey]))!;
    expect(() => toFacts(row, LIMITS)).not.toThrow();
    for (const column of Object.keys(row)) {
      const without = Object.fromEntries(Object.entries(row).filter(([name]) => name !== column));
      expect(() => toFacts(without, LIMITS), column).toThrow();
    }
    expect(Object.keys(toFacts(row, LIMITS).pair).sort()).toEqual([...names].sort());
  });
});
