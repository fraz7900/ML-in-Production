// T-041 S6a1b (design sections 5, 8 and 12: tests 2, 4, 4b, 5, 6b, 6c): POST /v1/talk-requests. Orders are forced with
// locks and seen in pg_locks. A role whose name starts with `slow` waits, between its facts and its INSERT, for the key
// that the test holds (a trigger of this suite); one named `empty` gets no row back from its INSERT.
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import { newOpaqueId, TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Delivery } from "../delivery.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { createBudget, LONG_CREATE_BUDGET_MS, useProductCreateBudget } from "../test-create-budget.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { capturedLog } from "../test-log-lines.js";
import { seedPracticeCall } from "../test-practice-call.js";

vi.mock("../auth/deadline.js", async (original) => (await import("../test-create-budget.js")).longerCreate(original));

describe.skipIf(skipDbTests)("asking for a practice call (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; type: string; id: string }>;
  const logged = capturedLog();
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await run(`CREATE FUNCTION test_park_talk() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN PERFORM pg_advisory_xact_lock(777); END IF;
      IF current_setting('application_name') LIKE 't029\\_empty%' THEN RETURN NULL; END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER test_park_talk BEFORE INSERT ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park_talk()");
    // For a role whose name starts with `fail`, the COMMIT of an insert fails.
    await run(`CREATE FUNCTION test_fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_fail%' THEN RAISE EXCEPTION 'test_commit'; END IF;
      RETURN NULL; END $$`);
    await run(`CREATE CONSTRAINT TRIGGER test_fail_commit AFTER INSERT ON talk_requests DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION test_fail_commit()`);
  }, 60_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  // A prefix for each test, so that the limit of registrations for each minute counts one test only.
  let scenarios = 0;
  const scenario = (overrides: { TALK_REQUEST_TTL_SECONDS?: number } = {}) =>
    new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, overrides, undefined, logged.log);
  beforeEach(() => {
    createBudget.ms = LONG_CREATE_BUDGET_MS;
    s = scenario();
    events = [];
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if ("request" in body) events.push(...accounts.map((to) => ({ to, type: body.type, id: body.request.id })));
      return send.call(this, accounts, body, ...rest);
    });
    logged.skip();
  });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  // People who can ask and be asked.
  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  const choice = (to: User | string, key: string = randomUUID()) => ({ kind: "practice", language: "en",
    promptId: "practice_short", to: typeof to === "string" ? to : to.accountId, idempotencyKey: key });
  const ask = (from: User, to: User | string, key?: string, role: Role = s.role("ask")) =>
    s.send(role, "POST", "/v1/talk-requests", from, choice(to, key));
  // A stored request of one minute, `age` old.
  async function stored(from: User, to: User, over: { status?: string; held?: boolean; age?: string; key?: string } = {}) {
    const { status = "pending", held = false, age = "1 second", key = randomUUID() } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now() - $7::interval, now() - $7::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, status, held, key, age);
    return id;
  }
  const statusOf = async (id: string) => (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0]!.status;
  const count = async (where: string, ...args: unknown[]) =>
    Number((await run(`SELECT count(*) FROM talk_requests WHERE ${where}`, ...args)).rows[0]!.count);
  const holder = (statements: Array<string | [string, unknown[]]>) => s.hold(s.role("holder"), statements);
  const talkKey = (who: User): [string, unknown[]] =>
    ["SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [who.accountId]];
  // What the waiting backends of a role wait for.
  type LockWait = { locktype: string; first: number | null; second: number | null };
  const waitingFor = async (role: Role) => (await run(`SELECT l.locktype, l.classid::int AS first, l.objid::int AS second
    FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE NOT l.granted AND a.application_name = $1`, role.appName)).rows as LockWait[];
  async function waitFor(role: Role, handle: { done: boolean }, expected: { locktype: string; first?: number; second?: number },
    allowDone = false) {
    let seen: LockWait[] = [];
    try {
      await s.until(`${role.name} waits for ${expected.locktype}`, async () => {
        if (handle.done) {
          if (allowDone) return true;
          throw new Error(`${role.name} finished before it waited`);
        }
        const waits = await waitingFor(role);
        if (waits.length > 0) seen = waits;
        const [wait] = waits;
        return waits.length === 1 && wait?.locktype === expected.locktype &&
          (expected.first === undefined || wait.first === expected.first) &&
          (expected.second === undefined || wait.second === expected.second);
      });
    } catch (cause) {
      throw new Error(`${role.name} expected ${JSON.stringify(expected)}; last saw ${JSON.stringify(seen)}`, { cause });
    }
    return seen;
  }
  const seq = async (who: User) => (await run("SELECT lock_seq FROM accounts WHERE id = $1", who.accountId)).rows[0]!.lock_seq;
  // The reply without what must differ from one request to the next.
  const bare = (reply: Awaited<ReturnType<typeof ask>>) => {
    const headers = Object.entries(reply.headers).filter(([name]) => name !== "date");
    return JSON.stringify([reply.statusCode, headers,
      reply.body.replace(/(treq|acct)_[\w-]+/g, "$1").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time")]);
  };

  it("answers a held request exactly like a shown one, and tells the person asked of the shown one only", async () => {
    const [a, b, c, d] = await people(4);
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", d!.accountId);
    const [shown, held] = [await ask(a!, b!), await ask(c!, d!)];
    expect(bare(held)).toBe(bare(shown));
    const request = TalkRequest.parse(shown.json());
    expect(request).toMatchObject({ requester: a!.accountId, recipient: b!.accountId, status: "pending" });
    expect(Date.parse(request.expiresAt) - Date.parse(request.createdAt)).toBe(60_000);
    expect(shown.headers["cache-control"]).toBe("private, no-store");
    expect([await count("id = $1 AND NOT held", request.id), await count("requester = $1 AND held", c!.accountId)]).toEqual([1, 1]);
    await expect.poll(() => events).toEqual([{ to: b!.accountId, type: "talk.request.received", id: request.id }]);
  });

  it("says not_available in one way for every visible reason, and names the reason in the log only", async () => {
    const [a, b, c, d] = await people(4);
    await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", b!.accountId, a!.accountId);
    await run("UPDATE accounts SET status = 'suspended' WHERE id = $1", c!.accountId);
    await run("UPDATE accounts SET profile_set = false WHERE id = $1", d!.accountId);
    const replies = [await ask(a!, b!), await ask(a!, c!), await ask(a!, d!), await ask(a!, newOpaqueId("acct"))];
    expect(new Set(replies.map(bare)).size).toBe(1);
    expect([replies[0]!.statusCode, replies[0]!.json()]).toEqual([409, { error: "not_available" }]);
    expect(replies[0]!.headers["cache-control"]).toBe("private, no-store");
    expect(await logged.refusals(4)).toEqual(["blocked", "suspended", "not_reachable", "not_reachable"]);
    expect(await count("requester = $1", a!.accountId)).toBe(0);
  });

  it("sends each of the other words with its status", async () => {
    const [a, b, c, d, e] = await people(5);
    for (const to of [b!, b!]) await stored(a!, to, { status: "declined" });
    const answers = [await ask(a!, b!)];
    await run("UPDATE accounts SET email_confirmed_at = NULL WHERE id = $1", c!.accountId);
    answers.push(await ask(c!, b!));
    for (let i = 0; i < 20; i += 1) await stored(d!, e!, { status: "expired" });
    answers.push(await ask(d!, b!));
    await run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", e!.accountId);
    answers.push(await ask(e!, b!));
    expect(answers.map((reply) => [reply.statusCode, reply.json<{ error: string }>().error])).toEqual([
      [429, "person_limit"], [409, "email_not_confirmed"], [429, "day_limit"], [409, "practice_off"]]);
    expect(await logged.refusals(4)).toEqual(["over_limit", "email_not_confirmed", "over_limit", "restricted"]);
  });

  it("asks the asker's own state first, and keeps a refused person from waiting", async () => {
    const [a, b, c] = await people(3);
    await run("UPDATE accounts SET status = 'suspended' WHERE id = $1", b!.accountId);
    await run("UPDATE accounts SET profile_set = false WHERE id = $1", c!.accountId);
    await holder([talkKey(a!), talkKey(b!), talkKey(c!)]);
    expect((await ask(a!, b!)).json()).toEqual({ error: "not_available" });
    const noProfile = await ask(c!, b!);
    expect([noProfile.statusCode, noProfile.json()]).toEqual([400, { error: "invalid_request" }]);
    expect(await count("requester = ANY($1)", [a!.accountId, c!.accountId])).toBe(0);
  });

  it("refuses asking oneself before anything is read about people or requests", async () => {
    const [a] = await people(1);
    await holder(["LOCK TABLE talk_requests, blocks, call_kind_switches IN ACCESS EXCLUSIVE MODE", talkKey(a!)]);
    const own = await ask(a!, a!);
    expect([own.statusCode, own.json(), own.headers["cache-control"]])
      .toEqual([400, { error: "invalid_request" }, "private, no-store"]);
    const nobody = await s.send(s.role("ask"), "POST", "/v1/talk-requests", undefined, choice(a!));
    expect([nobody.statusCode, nobody.headers["cache-control"]]).toEqual([401, "private, no-store"]);
    expect(events).toEqual([]);
  });

  it("allows ten asks in a minute", async () => {
    const [a] = await people(1);
    const replies = [];
    for (let i = 0; i < 11; i += 1) replies.push((await ask(a!, newOpaqueId("acct"))).statusCode);
    expect(replies).toEqual([...Array<number>(10).fill(409), 429]);
  });

  it("ends a run-out request of either of the two and makes the new one", async () => {
    const [a, b, c] = await people(3);
    const own = await stored(a!, c!, { age: "2 minutes", held: true });
    const theirs = await stored(b!, a!, { age: "2 minutes" });
    const made = await ask(a!, b!);
    expect(made.statusCode).toBe(201);
    expect([await statusOf(own), await statusOf(theirs)]).toEqual(["expired", "expired"]);
    const told = (id: string) => events.filter((event) => event.id === id).map((event) => event.to).sort();
    // The recipient of the held one is not told.
    await expect.poll(() => [told(own), told(theirs)]).toEqual([[a!.accountId], [a!.accountId, b!.accountId].sort()]);
  });

  it("waits for a sweep that holds the old row, and ends it itself when the sweep rolls back", async () => {
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const sweep = await holder([["UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", [old]]]);
    const role = s.role("ask");
    const asking = s.start(() => ask(a!, b!, undefined, role));
    await waitFor(role, asking, { locktype: "transactionid" });
    // What changes during the wait counts: the facts are read after it.
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", b!.accountId);
    await sweep.release();
    expect((await asking.promise).statusCode).toBe(201);
    expect(await statusOf(old)).toBe("expired");
    expect(await count("requester = $1 AND status = 'pending' AND held", a!.accountId)).toBe(1);
  });

  it("repeats a key with 200, also after the end and after a block, and refuses another choice", async () => {
    const [a, b, c] = await people(3);
    const key = randomUUID();
    // Stored in lower case, however the app writes it.
    const first = TalkRequest.parse((await ask(a!, b!, key.toUpperCase())).json());
    const again = await ask(a!, b!, key);
    expect([again.statusCode, again.json()]).toEqual([200, first]);
    await run("UPDATE talk_requests SET status = 'declined', closed_at = now() WHERE id = $1", first.id);
    await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", b!.accountId, a!.accountId);
    const later = await ask(a!, b!, key);
    expect([later.statusCode, later.json()]).toEqual([200, { ...first, status: "closed" }]);
    const other = await ask(a!, c!, key);
    expect([other.statusCode, other.json()]).toEqual([409, { error: "conflict" }]);
  });

  it("answers the same key sent twice at once with 201 and 200 and one request", async () => {
    const [a, b] = await people(2);
    const key = randomUUID();
    const gate = await holder(["SELECT pg_advisory_xact_lock(777)"]);
    const [slow, quick] = [s.role("slow"), s.role("quick")];
    const first = await s.park(slow, () => ask(a!, b!, key, slow));
    const second = await s.park(quick, () => ask(a!, b!, key, quick), slow);
    await gate.release();
    const replies = [await first.promise, await second.promise];
    expect(replies.map((reply) => reply.statusCode)).toEqual([201, 200]);
    expect(replies[1]!.json()).toEqual(replies[0]!.json());
  });

  it("lets nobody pass the daily limit with a second ask while the first is being stored", async () => {
    const [a, b, c, d] = await people(4);
    for (let i = 0; i < 19; i += 1) await stored(a!, d!, { status: "cancelled", age: "1 hour" });
    const gate = await holder(["SELECT pg_advisory_xact_lock(777)"]);
    const [slow, quick] = [s.role("slow"), s.role("quick")];
    const first = s.start(() => ask(a!, c!, undefined, slow));
    await waitFor(slow, first, { locktype: "advisory", first: 0, second: 777 });
    // The keys it holds here: both account keys and the pair key shared, both talk keys exclusive.
    const [low, high] = [await seq(a!), await seq(c!)].sort((x, y) => x - y);
    const held = (await run(`SELECT l.classid::int AS first, l.objid::int AS second, l.mode FROM pg_locks l
      JOIN pg_stat_activity x USING (pid) WHERE l.granted AND l.locktype = 'advisory' AND l.objsubid = 2
      AND x.application_name = $1 ORDER BY 1, 2`, slow.appName)).rows.map((row) => `${row.first},${row.second} ${row.mode}`);
    expect(held.sort()).toEqual([`0,${low} ShareLock`, `0,${high} ShareLock`, `${low},${high} ShareLock`,
      `${low},0 ExclusiveLock`, `${high},0 ExclusiveLock`].sort());
    const expectedWait = { locktype: "advisory", first: await seq(a!), second: 0 };
    const second = s.start(() => ask(a!, b!, undefined, quick));
    const waited = await waitFor(quick, second, expectedWait, true);
    // Had it got through, the asker would take it back, so that the first is not stopped by the one open request.
    if (second.done) await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE recipient = $1", b!.accountId);
    await gate.release();
    expect([(await first.promise).statusCode, (await second.promise).statusCode]).toEqual([201, 409]);
    expect(waited).toEqual([expectedWait]);
    expect(await count("requester = $1", a!.accountId)).toBe(20);
  });

  it("holds the sixth open request when two ask at once", async () => {
    const [b, t, u, ...others] = await people(7);
    for (const other of others) await stored(other, b!);
    const gate = await holder(["SELECT pg_advisory_xact_lock(777)"]);
    const [slow, quick] = [s.role("slow"), s.role("quick")];
    const first = await s.park(slow, () => ask(t!, b!, undefined, slow));
    const expectedWait = { locktype: "advisory", first: await seq(b!), second: 0 };
    const second = s.start(() => ask(u!, b!, undefined, quick));
    const waited = await waitFor(quick, second, expectedWait, true);
    await gate.release();
    expect([(await first.promise).statusCode, (await second.promise).statusCode]).toEqual([201, 201]);
    expect(waited).toEqual([expectedWait]);
    expect(await count("recipient = $1 AND NOT held AND status = 'pending'", b!.accountId)).toBe(5);
  });

  it.each([["shown", false], ["held", true]])("makes all three requests of a circle over three old %s rows", async (_, held) => {
    const [a, b, c] = await people(3);
    const old = [await stored(b!, a!, { age: "2 minutes", held }), await stored(c!, b!, { age: "2 minutes", held }),
      await stored(a!, c!, { age: "2 minutes", held })];
    const gate = await holder(["SELECT pg_advisory_xact_lock(777)"]);
    const asks = [];
    for (const [name, from, to] of [["slow_a", a!, b!], ["slow_b", b!, c!], ["slow_c", c!, a!]] as const) {
      const role = s.role(name);
      asks.push(await s.park(role, () => ask(from, to, undefined, role)));
    }
    await gate.release();
    expect(await Promise.all(asks.map(async (made) => (await made.promise).statusCode))).toEqual([201, 201, 201]);
    expect(await Promise.all(old.map(statusOf))).toEqual(["expired", "expired", "expired"]);
  });

  it("lets two ask each other at once, twenty times, with one request each time", async () => {
    const all = await people(40);
    for (let i = 0; i < 40; i += 2) {
      const [a, b] = [all[i]!, all[i + 1]!];
      const replies = await Promise.all([ask(a, b, undefined, s.role("quick")), ask(b, a, undefined, s.role("ask"))]);
      expect(replies.map((reply) => reply.statusCode).sort(), `round ${i / 2}`).toEqual([201, 409]);
    }
  });

  // F-T-041-1921.
  it("tells nobody of anything before the commit", async () => {
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const reply = await ask(a!, b!, undefined, s.role("fail"));
    expect(reply.statusCode).toBe(500);
    await new Promise(setImmediate);
    // Of these three only: an event of the test before may still arrive (F-T-041-1987).
    const mine = [a!, b!, c!].map((user) => user.accountId);
    expect(events.filter((event) => mine.includes(event.to))).toEqual([]);
    expect(await statusOf(old)).toBe("pending");
  });

  it("repeats an accepted and a cancelled request, and waits for nobody to do so", async () => {
    const [a, b, c] = await people(3);
    const seed = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId, { state: "ended", endedAt: new Date(), endKind: "hangup" });
    const { rows: [row] } = await run("SELECT idempotency_key AS key, prompt_id AS prompt FROM talk_requests WHERE id = $1",
      seed.requestId);
    const accepted = await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!, { ...choice(b!, row.key), promptId: row.prompt });
    expect([accepted.statusCode, accepted.json()]).toMatchObject([200, { status: "accepted", callId: seed.callId }]);
    const key = randomUUID();
    await stored(c!, b!, { status: "cancelled", key });
    await holder([talkKey(c!), talkKey(b!)]);
    const cancelled = await ask(c!, b!, key);
    expect([cancelled.statusCode, cancelled.json()]).toMatchObject([200, { status: "cancelled" }]);
  });

  it("stamps the lifetime that is set", async () => {
    const [a, b] = await people(2);
    await s.finish();
    s = scenario({ TALK_REQUEST_TTL_SECONDS: 200 });
    const request = TalkRequest.parse((await ask(a!, b!)).json());
    expect(Date.parse(request.expiresAt) - Date.parse(request.createdAt)).toBe(200_000);
  });

  it("leaves a held old request of the other person alone", async () => {
    const [a, b] = await people(2);
    const held = await stored(b!, a!, { age: "2 minutes", held: true });
    expect((await ask(a!, b!)).statusCode).toBe(201);
    expect(await statusOf(held)).toBe("pending");
  });

  // How long the longest wait of a role has lasted, from pg_locks; 0 if it waits for nothing.
  const waitedMs = async (role: Role) => Number((await run(`SELECT COALESCE(max(extract(epoch FROM
    clock_timestamp() - l.waitstart) * 1000), 0) AS ms FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE NOT l.granted AND a.application_name = $1`, role.appName)).rows[0]!.ms);
  const rowLock = (id: string): [string, unknown[]] => ["SELECT id FROM talk_requests WHERE id = $1 FOR UPDATE", [id]];
  const accountKey = (who: User): [string, unknown[]] =>
    ["SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [who.accountId]];

  // Test 7: whatever a create waits for, it reads the facts afterwards.
  it.each([
    ["the account key", "advisory", "held", (a: User) => accountKey(a),
      (_: User, b: User) => run("UPDATE accounts SET receive_calls = false WHERE id = $1", b.accountId)],
    ["a talk key, then a switch off", "advisory", "held", (_: User, __: string, b: User) => talkKey(b),
      (_: User, b: User) => run("UPDATE accounts SET practice_requests = false WHERE id = $1", b.accountId)],
    ["a talk key", "advisory", "not_available", (_: User, __: string, b: User) => talkKey(b),
      (a: User, b: User) => run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", b.accountId, a.accountId)],
    ["the old row, held by a sweep", "transactionid", "unauthorized", (_: User, old: string): [string, unknown[]] =>
      ["UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", [old]],
    (a: User) => run("DELETE FROM sessions WHERE account_id = $1", a.accountId)],
    ["the old row, held by a cancel", "transactionid", "practice_off", (_: User, old: string): [string, unknown[]] =>
      ["UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE id = $1", [old]],
    (a: User) => run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", a.accountId)],
  ] as const)("counts what changes while it waits for %s", async (_, locktype, expected, lock, change) => {
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const gate = await holder([lock(a!, old, b!)]);
    const role = s.role("ask");
    const asking = s.start(() => ask(a!, b!, undefined, role));
    await waitFor(role, asking, { locktype });
    await change(a!, b!);
    await gate.release();
    const reply = await asking.promise;
    if (expected === "held") expect(await count("requester = $1 AND status = 'pending' AND held", a!.accountId)).toBe(1);
    else expect(reply.json()).toEqual({ error: expected });
  });

  // Test 7b. The 2 s are read off the reply; the waits that are passed meanwhile are read from pg_locks.
  it("gives up after 2 s, writes nothing, and lets a later ask of the same person through", async () => {
    useProductCreateBudget();
    const [a, b, c, d] = await people(4);
    const old = await stored(a!, c!, { age: "2 minutes" });
    await holder([rowLock(old)]);
    const [stuck, later, key] = [s.role("stuck"), s.role("later"), randomUUID()];
    const from = performance.now();
    const first = await s.park(stuck, () => ask(a!, b!, key, stuck));
    await s.until("the first ask has waited", async () => await waitedMs(stuck) > 500);
    const second = s.start(() => ask(d!, b!, undefined, later));
    const reply = await first.promise;
    const took = performance.now() - from;
    expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
    expect(took).toBeGreaterThan(1_900);
    expect(took).toBeLessThan(2_900);
    expect((await second.promise).statusCode).toBe(201);
    expect(await count("requester = $1 AND id <> $2", a!.accountId, old)).toBe(0);
    await s.finish();
    s = scenario();
    expect((await ask(a!, b!, key)).statusCode).toBe(201);
  });

  it("has 2 s for all its waits together", async () => {
    useProductCreateBudget();
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const [key, row] = [await s.hold(s.role("holder"), [talkKey(b!)]), await s.hold(s.role("sweeper"), [rowLock(old)])];
    const role = s.role("ask");
    const from = performance.now();
    const asking = await s.park(role, () => ask(a!, b!, undefined, role));
    await s.until("it has waited for the key", async () => await waitedMs(role) > 1_200);
    await key.release();
    expect((await asking.promise).statusCode).toBe(503);
    expect(performance.now() - from).toBeLessThan(2_900);
    await row.release();
  });

  // Test 7c.
  it("keeps only three creates of a server on a connection, and leaves the rest of the server free", async () => {
    useProductCreateBudget();
    const [a, b, c, friend, ...others] = await people(14);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const key = randomUUID();
    await stored(friend!, c!, { key });
    await holder([rowLock(old)]);
    const role = s.role("ask");
    const asks = [await s.park(role, () => ask(a!, b!, undefined, role))];
    for (const other of others) asks.push(s.start(() => ask(other, b!, undefined, role)));
    await s.until("two more wait for the person asked", async () => (await s.blockedBackends(role)).length === 3);
    expect((await s.send(role, "GET", "/v1/me/profile", c!)).statusCode).toBe(200);
    // A repeat and a refused person take no place.
    expect((await ask(friend!, c!, key, role)).statusCode).toBe(200);
    expect((await ask(c!, newOpaqueId("acct"), undefined, role)).statusCode).toBe(409);
    // All three were answered while the three creates still waited. No bound by the clock (F-T-041-1982).
    expect((await s.blockedBackends(role)).length).toBe(3);
    const replies = await Promise.all(asks.map(async (asking) => (await asking.promise).statusCode));
    expect(replies.filter((status) => status !== 503 && status !== 201)).toEqual([]);
    expect(replies[0]).toBe(503);
  });

  // F-T-041-1981.
  it("has three places for the whole server, also when the creates ask different people", async () => {
    useProductCreateBudget();
    const all = await people(10);
    const [asked, askers] = [all.slice(0, 5), all.slice(5)];
    await holder(asked.map(talkKey));
    const role = s.role("ask");
    const asks = askers.map((asker, i) => s.start(() => ask(asker, asked[i]!, undefined, role)));
    await s.until("three wait", async () => (await s.blockedBackends(role)).length >= 3);
    // The other two have the time to take a connection, if anything let them.
    await new Promise((done) => setTimeout(done, 500));
    expect((await s.blockedBackends(role)).length).toBe(3);
    await Promise.all(asks.map((asking) => asking.promise));
  });

  it("counts the 2 s from before the wait for a place", async () => {
    useProductCreateBudget();
    const [b, c, ...askers] = await people(8);
    const first = await holder([talkKey(b!)]);
    await s.hold(s.role("second"), [talkKey(c!)]);
    const role = s.role("ask");
    const front = askers.slice(0, 3).map((asker) => s.start(() => ask(asker, b!, undefined, role)));
    await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
    const from = performance.now();
    const behind = askers.slice(3).map((asker) => s.start(async () =>
      [(await ask(asker, c!, undefined, role)).statusCode, performance.now() - from] as const));
    await new Promise((done) => setTimeout(done, 1_200));
    await first.release();
    await Promise.all(front.map((asking) => asking.promise));
    const seen = await Promise.all(behind.map((asking) => asking.promise));
    expect(seen.map(([status]) => status)).toEqual([503, 503, 503]);
    // A new 2 s once the place is got would end after 3.2 s at the soonest.
    expect(Math.max(...seen.map(([, took]) => took))).toBeLessThan(2_900);
  });

  it("lets a server shut down while creates wait, for a place or a lock", async () => {
    useProductCreateBudget();
    const [b, ...askers] = await people(6);
    await holder([talkKey(b!)]);
    const role = s.role("ask");
    const url = `${await role.app.listen({ port: 0, host: "127.0.0.1" })}/v1/talk-requests`;
    // `agent: false`: a connection of its own for each, closed after the reply, so that none is kept open afterwards.
    const post = (asker: User) => new Promise<number>((resolve, reject) => {
      const body = JSON.stringify(choice(b!));
      httpRequest(url, { method: "POST", agent: false, headers: { authorization: `Bearer ${asker.sessionToken}`,
        "content-type": "application/json", "content-length": Buffer.byteLength(body) } },
      (reply) => { reply.resume(); reply.on("end", () => resolve(reply.statusCode!)); }).on("error", reject).end(body);
    });
    const asks = askers.map((asker) => s.start(() => post(asker)));
    await s.until("three wait for the lock", async () => (await s.blockedBackends(role)).length === 3);
    await role.app.close();
    expect(await Promise.all(asks.map((asking) => asking.promise))).toEqual(askers.map(() => 503));
  });

  it("answers 503 and logs its own word when the insert gives no row, and commits nothing", async () => {
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const reply = await ask(a!, b!, undefined, s.role("empty"));
    expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
    expect(await logged.refusals()).toEqual(["talk_insert_met_row"]);
    expect(await statusOf(old)).toBe("pending");
  });
});
