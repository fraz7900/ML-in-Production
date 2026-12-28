// T-041 S6c2 (design section 9 "The other cases", section 12: the yes's half of test 7, test 8 and the yes's part of 13):
// a yes beside everything else. Each order is forced with a lock and seen in pg_locks. Step 6 of test 10b and the late
// yes (test 10) are in accept.test.ts; test 7 of the create, test 12 and the ends beside each other are in end.test.ts
// and block-closing.test.ts.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia, PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { againOn503, callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { sweepTalkRequests } from "./end.js";

vi.mock("../auth/deadline.js", async (original) => (await import("../test-create-budget.js")).longerCreate(original));

type Reply = { statusCode: number; json(): { error?: string; id?: string } };

class ParkWaitError extends Error {
  constructor(name: string, expected: string, readonly waits: string[], cause: unknown) {
    super(`${name} expected ${expected}; last saw ${JSON.stringify(waits)}`, { cause });
  }
}
type Act = (as: Role) => PromiseLike<Reply>;

describe.skipIf(skipDbTests)("a yes beside everything else (requires compose)", { timeout: 120_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let deadlocks = 0;
  let watched: Set<string>;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  // A role whose name starts with `slow` waits, with its call written and not committed, for the key that the test holds;
  // one whose name starts with `slow_write` also waits before it writes a request.
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run(`CREATE FUNCTION test_park() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow\\_write%'
          OR (TG_TABLE_NAME = 'calls' AND current_setting('application_name') LIKE 't029\\_slow%') THEN
        PERFORM pg_advisory_xact_lock(777, hashtext(current_schema())); END IF;
      RETURN NEW; END $$;
      CREATE TRIGGER test_park AFTER INSERT ON calls FOR EACH ROW EXECUTE FUNCTION test_park();
      CREATE TRIGGER test_park BEFORE INSERT OR UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park()`);
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 60_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  let scenarios = 0;
  beforeEach(() => {
    // A practice call takes only a room id as LiveKit gives it.
    [s, watched, deadlocks] = [new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, {},
      { ...idleMedia, open: async () => "RM_test" }), new Set(), 0];
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  });
  afterEach(async () => {
    await s.finish();
    vi.restoreAllMocks();
    expect(deadlocks).toBe(0);
  });

  // Every role's connections are watched for a deadlock from their first statement on.
  function role(name: string): Role {
    const made = s.role(name);
    if (!watched.has(name)) {
      watched.add(name);
      made.pool.on("connect", (client) => {
        (client as unknown as { connection: NodeJS.EventEmitter }).connection
          .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
      });
    }
    return made;
  }
  async function people(count: number): Promise<User[]> {
    role("setup");
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  async function stored(from: User, to: User, age = "1 second") {
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at,
      expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now() - $5::interval,
      now() - $5::interval + interval '1 minute')`, id, from.accountId, to.accountId, randomUUID(), age);
    return id;
  }
  const act = (who: User, id: string, action: string) => (as: Role) =>
    s.send(as, "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action }, { "call-view": "2" });
  const yes = (who: User, id: string) => act(who, id, "accept");
  const ask = (from: User, to: User) => (as: Role) => s.send(as, "POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const block = (by: User, other: User) => (as: Role) =>
    s.send(as, "POST", "/v1/blocks", by, { accountId: other.accountId });
  // The phone of `who` registers again, so that their account is closed. The first half is done here.
  async function closing(who: User, name = "closing"): Promise<Act> {
    const register = await callPeople(role(name).app, suite.pool).closing(who);
    return () => againOn503(register) as PromiseLike<Reply>;
  }
  const ring = (from: User, friendshipId: string) => (as: Role) =>
    s.send(as, "POST", "/v1/calls", from, { friendshipId });
  const sweep = (as: Role = role("sweep")) =>
    sweepTalkRequests({ pool: as.pool, delivery: new Delivery(undefined) } as unknown as Services);

  const statusOf = async (id: string) =>
    (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0]!.status as string;
  const callsOf = async (id: string) => (await run("SELECT state FROM calls WHERE talk_request_id = $1", id)).rows
    .map((row) => row.state as string);
  const live = async (who: User) => (await run(`SELECT 1 FROM calls WHERE state IN ('ringing','accepted')
    AND $1 IN (caller, callee)`, who.accountId)).rowCount;
  const answered = async (reply: PromiseLike<Reply>) => {
    const got = await reply;
    return got.statusCode < 300 ? got.statusCode : `${got.statusCode} ${got.json().error}`;
  };
  const waitingFor = async (as: Role) => (await run(`SELECT l.locktype,
    (l.classid = 777 AND l.objid::int = hashtext(current_schema()) AND l.objsubid = 2) AS test_gate
    FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE NOT l.granted AND a.application_name = $1
      AND NOT (l.locktype = 'advisory' AND l.classid = 0 AND l.objid = 0)`, as.appName)).rows as
      Array<{ locktype: string; test_gate: boolean }>;
  // Starts it and waits until it waits for something of this test; a closing also queues for the key (0, 0).
  async function park(name: string, request: Act, kind?: string, atTestGate = false) {
    const as = role(name);
    const handle = s.start(async () => await request(as));
    let waits: string[] = [];
    try {
      await s.until(`${name} waits`, async () => {
        if (handle.done) throw new Error(`${name} finished before it waited: ${JSON.stringify(await answered(handle.promise))}`);
        const current = await waitingFor(as);
        if (current.length > 0) waits = current.map((wait) => wait.locktype);
        return kind === undefined ? current.length > 0 : current.length === 1 && current[0]?.locktype === kind &&
          (!atTestGate || current[0].test_gate);
      }, 10_000);
    } catch (cause) {
      if (kind === undefined) throw cause;
      throw new ParkWaitError(name, atTestGate ? `${kind} key 777` : kind, waits, cause);
    }
    return { waits, promise: handle.promise, done: () => handle.done };
  }
  const holdKey = () => s.hold(role("holder"), ["SELECT pg_advisory_xact_lock(777, hashtext(current_schema()))"]);
  const holdRow = (id: string) =>
    s.hold(role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
  // `first` stops before its write, with everything it locks before that; `second` then waits behind it.
  async function behind(first: Act, second: Act, kind: string, name = "slow_first", secondIsClosing = false) {
    const key = await holdKey();
    const one = await park(name, first, "advisory", true);
    const two = await park("second", second, kind).catch(async (error: unknown) => {
      // A closing may wait for its key past the yes's 3 s: the yes has then given up, and nothing waited behind it.
      if (secondIsClosing && error instanceof ParkWaitError && error.waits.length === 0 &&
        one.done() && String(await answered(one.promise)).startsWith("503")) return undefined;
      throw error;
    });
    const waits = two?.waits ?? [];
    await key.release();
    return { waits, replies: [await answered(one.promise), two ? await answered(two.promise) : "not run"] };
  }
  // Whether somebody who is not a role of this test holds the key of all closings, (0, 0).
  const heldElsewhere = async () => (await run(`SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE l.locktype = 'advisory' AND l.classid = 0 AND l.objid = 0 AND l.granted
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND a.application_name <> ALL($1)`, [...watched].map((name) => role(name).appName))).rowCount! > 0;
  // Another suite may hold that key, which is the whole database's, for longer than a waiting yes lasts. A half whose yes
  // answered 503 is run again with new people (F-T-041-2188), but only if `pg_locks` showed such a holder while it ran:
  // any other 503 is a fault (F-T-041-2453).
  async function unlessGivenUp<T extends { replies: unknown[] }>(half: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      let held = false;
      let over = false;
      const watching = (async () => {
        while (!over) {
          held = await heldElsewhere() || held;
          await delay(50);
        }
      })();
      const got = await half().finally(() => { over = true; });
      await watching;
      if (tries === 3 || !held || !got.replies.some((reply) => String(reply).startsWith("503"))) return got;
    }
  }

  // Test 7: a fact that changes while the yes waits for its row counts as it is after the wait.
  type Change = (a: User, b: User) => Promise<unknown>;
  const set = (what: string, who: User) => run(`UPDATE accounts SET ${what} WHERE id = $1`, who.accountId);
  const signOut = (who: User) => run("DELETE FROM sessions WHERE account_id = $1", who.accountId);
  const bar = (who: User) => run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", who.accountId);
  const busy = async (who: User) => seedPracticeCall(suite.pool, who.accountId, (await people(1))[0]!.accountId);
  it.each<[string, number | string, Change]>([
    ["A was blocked", "409 not_available", (a, b) => run("INSERT INTO blocks VALUES ($1, $2)", a.accountId, b.accountId)],
    ["A got into a call", "409 not_available", (a) => busy(a)],
    ["B got into a call", "409 conflict", (_, b) => busy(b)],
    ["A signed out", "409 not_available", (a) => signOut(a)],
    ["B signed out", "401 unauthorized", (_, b) => signOut(b)],
    ["A was barred", "409 not_available", (a) => bar(a)],
    ["B was barred", "409 practice_off", (_, b) => bar(b)],
    ["the switch went off", "409 practice_off", () => run("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'")],
    // Receiving off decides at the create only: the yes is the person's own act.
    ["B turned receiving off", 200, (_, b) => set("receive_calls = false", b)],
  ])("judges the facts after the row: %s while the yes waited (%s)", async (_, reply, change) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await holdRow(id);
    const saying = await park("yes", yes(b!, id), "transactionid");
    await change(a!, b!);
    await holder.release();
    try {
      expect(await answered(saying.promise)).toBe(reply);
      expect((await callsOf(id)).length).toBe(reply === 200 ? 1 : 0);
    } finally {
      await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    }
  });

  // Test 8. "Not now" and cancel: the row decides.
  it.each(["cancel", "decline"])("a yes beside a %s: whoever has the row first wins", async (action) => {
    const [a, b, c, d] = await people(4);
    const [ab, cd] = [await stored(a!, b!), await stored(c!, d!)];
    const first = await behind(yes(b!, ab), act(action === "cancel" ? a! : b!, ab, action), "transactionid");
    expect(first).toEqual({ waits: ["transactionid"], replies: [200, "409 conflict"] });
    expect([await statusOf(ab), await callsOf(ab)]).toEqual(["accepted", ["accepted"]]);
    const last = await behind(act(action === "cancel" ? c! : d!, cd, action), yes(d!, cd), "transactionid", "slow_write");
    expect(last).toEqual({ waits: ["transactionid"], replies: [200, "409 conflict"] });
    expect(await callsOf(cd)).toEqual([]);
  });

  it("a sweep passes the row of a yes without waiting, and a yes behind a sweep finds the request ended", async () => {
    const [a, b, c, d] = await people(4);
    const [ab, cd] = [await stored(a!, b!, "58 seconds"), await stored(c!, d!, "2 minutes")];
    const key = await holdKey();
    const saying = await park("slow_yes", yes(b!, ab));
    await s.until("its time is over", async () =>
      (await run("SELECT expires_at < clock_timestamp() AS over FROM talk_requests WHERE id = $1", ab)).rows[0]!.over);
    // It stops at no trigger and at no row: it takes the other one only.
    await sweep();
    expect(await statusOf(cd)).toBe("expired");
    await key.release();
    expect([await answered(saying.promise), await statusOf(ab)]).toEqual([200, "accepted"]);

    const [e, f] = await people(2);
    const ef = await stored(e!, f!, "2 minutes");
    const last = await behind((as) => sweep(as).then(() => ({ statusCode: 200, json: () => ({}) })),
      yes(f!, ef), "transactionid", "slow_write");
    expect(last).toEqual({ waits: ["transactionid"], replies: [200, "409 conflict"] });
    expect(await callsOf(ef)).toEqual([]);
  });

  it.each(["the asker", "the person asked"])("a yes beside a block by %s, both ways round", async (who) => {
    const [a, b, c, d] = await people(4);
    const [ab, cd] = [await stored(a!, b!), await stored(c!, d!)];
    const by = (x: User, y: User) => who === "the asker" ? block(x, y) : block(y, x);
    const first = await behind(yes(b!, ab), by(a!, b!), "advisory");
    expect(first).toEqual({ waits: ["advisory"], replies: [200, 204] });
    expect([await callsOf(ab), await live(a!)]).toEqual([["ended"], 0]);
    const last = await behind(by(c!, d!), yes(d!, cd), "advisory", "slow_write");
    expect(last).toEqual({ waits: ["advisory"], replies: [204, "409 conflict"] });
    expect([await statusOf(cd), await callsOf(cd)]).toEqual(["withdrawn_block", []]);
  });

  // Behind a closing the request has ended, which the yes sees before it reads a sign-in (design section 9, step 2).
  it.each(["the asker", "the person asked"])("a yes beside a closing of %s, both ways round", async (who) => {
      const gone = (x: User, y: User) => who === "the asker" ? x : y;
      const first = await unlessGivenUp(async () => {
        const [a, b] = await people(2);
        const ab = await stored(a!, b!);
        const result = await behind(yes(b!, ab), await closing(gone(a!, b!), "second"), "advisory", "slow_first", true);
        return { ...result, a: a!, b: b!, ab };
      });
      expect([first.waits, first.replies]).toEqual([["advisory"], [200, 201]]);
      expect([await callsOf(first.ab), await live(first.a), await live(first.b)]).toEqual([["ended"], 0, 0]);
      const [c, d] = await people(2);
      const cd = await stored(c!, d!);
      const last = await behind(await closing(gone(c!, d!), "slow_write"), yes(d!, cd), "advisory", "slow_write");
      expect(last).toEqual({ waits: ["advisory"], replies: [201, "409 conflict"] });
      expect([await statusOf(cd), await callsOf(cd)]).toEqual(["withdrawn_closed", []]);
    });

  it("keeps three closings behind a yes in line: each is stored, and no call is left", async () => {
    const got = await unlessGivenUp(async () => {
      const [a, b, c] = await people(3);
      const id = await stored(a!, b!);
      const closes = [await closing(a!, "one"), await closing(b!, "two"), await closing(c!, "three")];
      const key = await holdKey();
      const saying = await park("slow_yes", yes(b!, id), "advisory", true);
      const first = await park("one", closes[0]!).catch(async (error: unknown) => {
        if (saying.done() && String(await answered(saying.promise)).startsWith("503")) return undefined;
        throw error;
      });
      // The two behind the first one wait at the key of all closings, (0, 0).
      const atTheirKey = async (name: string, request: Act) => {
        const as = role(name);
        const handle = s.start(async () => await request(as));
        await s.until(`${name} queues`, async () => !handle.done && (await s.blockedBackends(as)).length > 0);
        return { promise: handle.promise };
      };
      const queued = first ? [first, await atTheirKey("two", closes[1]!), await atTheirKey("three", closes[2]!)] : [];
      await key.release();
      const replies = [await answered(saying.promise), ...await Promise.all(queued.map((one) => answered(one.promise)))];
      return { replies, id };
    });
    expect(got.replies).toEqual([200, 201, 201, 201]);
    expect(await callsOf(got.id)).toEqual(["ended"]);
  });

  // Creates of either person beside the yes. They take no row of the yes but the asker's run-out ones.
  it("a create of either person does not wait for a yes, and what it made ends", async () => {
    const [a, b, c, d] = await people(4);
    const id = await stored(a!, b!);
    const key = await holdKey();
    const saying = await park("slow_yes", yes(b!, id));
    // The asker's request still reads as open, so a second one is a conflict.
    expect(await answered(ask(a!, c!)(role("askA")))).toBe("409 conflict");
    const made = await ask(b!, d!)(role("askB"));
    expect(made.statusCode).toBe(201);
    await key.release();
    expect(await answered(saying.promise)).toBe(200);
    // The sweep of the two, right after the yes.
    expect(await statusOf(made.json().id!)).toBe("withdrawn_call");

    const [e, f, g] = await people(3);
    const ef = await stored(e!, f!);
    const writing = await holdKey();
    const creating = await park("slow_write", ask(f!, g!), "advisory", true);
    expect(await answered(yes(f!, ef)(role("yes")))).toBe(200);
    await writing.release();
    const late = await creating.promise;
    // It was made after that sweep: the timer's ends it.
    await sweep();
    expect([late.statusCode, await statusOf(late.json().id!)]).toEqual([201, "withdrawn_call"]);
  });

  it("a create of the asker waits for the run-out row that a late yes holds", async () => {
    const [a, b, c] = await people(3);
    const id = await stored(a!, b!, "2 minutes");
    const late = await behind(yes(b!, id), ask(a!, c!), "transactionid", "slow_write");
    expect(late).toEqual({ waits: ["transactionid"], replies: ["409 conflict", 201] });
    expect(await statusOf(id)).toBe("expired");
  });

  // The other way round (F-T-041-2191): the create ends the run-out request and is not committed, and the yes waits.
  it.each(["the asker", "the person asked"])("a late yes waits behind a create of %s that ends the run-out row", async (who) => {
    const [a, b, c] = await people(3);
    const id = await stored(a!, b!, "2 minutes");
    const create = who === "the asker" ? ask(a!, c!) : ask(b!, a!);
    const got = await behind(create, yes(b!, id), "transactionid", "slow_write");
    expect(got).toEqual({ waits: ["transactionid"], replies: [201, "409 conflict"] });
    expect([await statusOf(id), await callsOf(id)]).toEqual(["expired", []]);
  });

  // A friend's ring for a shared person, in every role: the database keeps one live call for each.
  const ROLES = (["asker", "asked"] as const).flatMap((shared) =>
    (["rings", "is rung"] as const).map((does) => [shared, does] as const));
  it.each(ROLES)("a yes beside a friend's ring in which the %s %s, both ways round", async (shared, does) => {
    const rounds = await Promise.all([0, 1].map(async () => {
      const [a, b, f] = await people(3);
      const one = shared === "asker" ? a! : b!;
      const friendship = await s.callEnabled(f!, one);
      return { id: await stored(a!, b!), one, b: b!, ring: ring(does === "rings" ? one : f!, friendship) };
    }));
    const [x, y] = rounds;
    const first = await behind(yes(x!.b, x!.id), x!.ring, "transactionid");
    // The friend who loses reads what a person who does not receive reads; whoever is busy themselves reads `conflict`.
    expect(first).toEqual({ waits: ["transactionid"], replies: [200, does === "rings" ? "409 conflict" : "409 receiving_off"] });
    expect(await live(x!.one)).toBe(1);
    const last = await behind(y!.ring, yes(y!.b, y!.id), "transactionid");
    expect(last).toEqual({ waits: ["transactionid"], replies: [201, shared === "asked" ? "409 conflict" : "409 not_available"] });
    expect([await statusOf(y!.id), await callsOf(y!.id), await live(y!.one)]).toEqual(["pending", [], 1]);
  });

  it("refuses a yes while a friend's ring replaces the person's older call", async () => {
    const [a, b, f] = await people(3);
    const friendship = await s.callEnabled(f!, b!);
    const old = (await ring(f!, friendship)(role("setup"))).json().id!;
    expect((await s.send(role("setup"), "POST", `/v1/calls/${old}/actions`, b!,
      { callId: old, action: "accept" })).statusCode).toBe(200);
    const id = await stored(a!, b!);
    const key = await holdKey();
    const replacing = await park("slow_ring", ring(f!, friendship));
    expect(await answered(yes(b!, id)(role("yes")))).toBe("409 conflict");
    await key.release();
    expect([await answered(replacing.promise), await statusOf(id), await live(b!)]).toEqual([201, "pending", 1]);
  });

  // A second yes that shares a person: it waits at the insert. Nobody has two open requests of their own, so the two
  // never share their asker.
  const SHARED = [["asker", "asked"], ["asked", "asker"], ["asked", "asked"]] as const;
  it.each(SHARED)("two yeses that share a person, the %s of one and the %s of the other", async (mine, theirs) => {
    const [a, b, c] = await people(3);
    const one = mine === "asker" ? a! : b!;
    const [from, to] = theirs === "asker" ? [one, c!] : [c!, one];
    const [ab, other] = [await stored(a!, b!), await stored(from, to)];
    const both = await behind(yes(b!, ab), yes(to, other), "transactionid");
    expect(both).toEqual({ waits: ["transactionid"], replies: [200, theirs === "asked" ? "409 conflict" : "409 not_available"] });
    // The loser's request is open still, or the winner's sweep of its two has ended it already.
    expect(["pending", "withdrawn_call"]).toContain(await statusOf(other));
    expect([await callsOf(other), await live(one)]).toEqual([[], 1]);
  });

  it("counts a deadlock made on purpose", async () => {
    const [one, two] = [await role("one").pool.connect(), await role("two").pool.connect()];
    const lock = (client: typeof one, key: number) => client.query("SELECT pg_advisory_xact_lock(-41063, $1)", [key]);
    try {
      for (const client of [one, two]) await client.query("BEGIN");
      await lock(one, 1);
      await lock(two, 2);
      await Promise.allSettled([lock(one, 2), lock(two, 1)]);
      expect(deadlocks).toBe(1);
    } finally {
      for (const client of [one, two]) { await client.query("ROLLBACK"); client.release(); }
      deadlocks = 0;
    }
  });

  // Test 13 with accepts: the real closing and block beside a yes, creates, a cancel and the sweep.
  it.each(["closing", "block"])("leaves no circle, no 500 and no call of a gone pair in 20 mixed rounds with a %s", async (by) => {
    for (let round = 0; round < 20; round++) {
      const [a, b, c, d] = await people(4);
      const [ab, ca] = [await stored(a!, b!), await stored(c!, a!)];
      const ender = by === "block" ? block(a!, b!) : await closing(a!);
      const late = () => new Promise((done) => setTimeout(done, round % 7));
      const jobs: Array<() => Promise<unknown>> = [
        async () => { if (round % 2) await late(); return answered(ender(role("closing"))); },
        async () => { if (round % 3) await late(); return answered(yes(b!, ab)(role("yes"))); },
        () => answered(yes(a!, ca)(role("yesA"))),
        () => answered(ask(b!, d!)(role("ask"))),
        () => answered(ask(d!, a!)(role("askD"))),
        () => answered(act(c!, ca, "cancel")(role("cancel"))),
        () => sweep(),
      ];
      const done = await Promise.all(jobs.map((job) => job()));
      expect(done.filter((reply) => String(reply).startsWith("500"))).toEqual([]);
      expect(done[0]).toBe(by === "block" ? 204 : 201);
      const gone = by === "block" ? [b!.accountId] : [b!.accountId, c!.accountId, d!.accountId];
      expect((await run(`SELECT 1 FROM calls WHERE state = 'accepted' AND $1 IN (caller, callee)
        AND (caller = ANY($2) OR callee = ANY($2))`, a!.accountId, gone)).rowCount).toBe(0);
      expect((await run(`SELECT 1 FROM talk_requests r WHERE r.id = ANY($1) AND (status = 'accepted') <>
        EXISTS (SELECT 1 FROM calls c WHERE c.talk_request_id = r.id)`, [ab, ca])).rowCount).toBe(0);
      if (by === "closing") {
        expect((await run(`SELECT 1 FROM talk_requests WHERE status = 'pending' AND $1 IN (requester, recipient)`,
          a!.accountId)).rowCount).toBe(0);
      }
    }
  });
});
