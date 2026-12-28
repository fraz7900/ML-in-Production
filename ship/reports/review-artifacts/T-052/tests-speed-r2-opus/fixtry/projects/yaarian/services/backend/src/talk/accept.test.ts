// T-041 S6c1 (design sections 5, 9 and 12: tests 9, 10, 10c, 11 and step 6 of 10b): saying yes. Orders are forced with locks.
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkCallView, TalkRequest } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { isAcceptingSession } from "../calls/accept-session.js";
import { Delivery } from "../delivery.js";
import { idleMedia, PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { RoomCreateNotSent } from "../rooms/media.js";
import { againOn503, callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { bareReply } from "../test-talk-bare.js";

describe.skipIf(skipDbTests)("saying yes to a practice request (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; type: string; status?: string; callId?: string | undefined }>;
  let pushes: ReturnType<typeof vi.fn<() => void>>;
  let roomFails = 0;
  let lines: string[];
  const media = { ...idleMedia, open: async () => {
    await gate;
    if (roomFails-- > 0) throw new RoomCreateNotSent();
    if (roomLost) throw new Error("no answer");
    return "RM_test";
  } };
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  const enable = (on: boolean) => run("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", on);

  // A role whose name starts with `slow` waits, between the accepted request and its call, for the key that the test holds.
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run(`CREATE FUNCTION test_park_call() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN
        PERFORM pg_advisory_xact_lock(777, hashtext(current_schema())); END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER test_park_call BEFORE INSERT ON calls FOR EACH ROW EXECUTE FUNCTION test_park_call()");
    // The schemas of all suites are built one after another, so a set-up may wait for many (F-T-041-2192).
  }, 60_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  let scenarios = 0;
  const scenario = (limits: object = {}) =>
    new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, limits, media,
      (line) => { lines.push(line); });
  beforeEach(async () => {
    await enable(true);
    [events, lines, roomFails, pushes, s] = [[], [], 0, vi.fn<() => void>(), scenario()];
    [gate, roomLost] = [undefined, false];
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "talk.request.updated" || body.type === "call.accepted") {
        events.push(...accounts.map((to) => ({ to, type: body.type, ...(body.type === "call.accepted"
          ? { callId: body.callId } : { status: body.request.status, callId: body.request.callId }) })));
      }
      return send.call(this, accounts, body, ...rest);
    });
    vi.spyOn(Delivery.prototype, "standard").mockImplementation(pushes);
    vi.spyOn(Delivery.prototype, "voip").mockImplementation(pushes);
  });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  async function stored(from: User, to: User, over: { held?: boolean; age?: string; status?: string; kind?: string } = {}) {
    const { held = false, age = "1 second", status = "pending", kind = "practice" } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, status, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, $8, $2, $3, 'en', 'practice_short', $4, $7::text, $5,
      now() - $6::interval, now() - $6::interval + interval '1 minute', CASE WHEN $7::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, held, randomUUID(), age, status, kind);
    return id;
  }
  // The room is made only when the test lets it, or gives no clear answer.
  let gate: Promise<void> | undefined;
  let roomLost = false;
  function shutRoom() {
    let open!: () => void;
    gate = new Promise<void>((done) => { open = done; });
    return open;
  }
  const timeUp = (id: string) => run(`UPDATE calls SET created_at = created_at - interval '1 hour',
    accepted_at = accepted_at - interval '1 hour', planned_end_at = planned_end_at - interval '1 hour'
    WHERE talk_request_id = $1`, id);
  const yes = (who: User, id: string, role: Role = s.role("yes")) => s.send(role, "POST", `/v1/talk-requests/${id}/actions`,
    who, { requestId: id, action: "accept" }, { "call-view": "2" });
  const get = (url: string, who: User) => s.send(s.role("read"), "GET", url, who);
  const calls = async (id: string) => (await run("SELECT * FROM calls WHERE talk_request_id = $1", id)).rows;
  const statusOf = async (id: string) => (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0]!.status as string;
  const set = (who: User, assignment: string) => run(`UPDATE accounts SET ${assignment} WHERE id = $1`, who.accountId);
  const bar = (who: User) => run("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", who.accountId);
  const signOut = (who: User) => run("DELETE FROM sessions WHERE account_id = $1", who.accountId);
  const inCall = async (who: User) => seedPracticeCall(suite.pool, who.accountId, (await people(1))[0]!.accountId);
  // Another call of `who`, written and not yet committed: the accept's INSERT waits for it.
  async function otherCall(who: User) {
    const [other] = await people(1);
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await seedPracticeCall(client as unknown as Pool, who.accountId, other!.accountId);
    return async (end: "COMMIT" | "ROLLBACK") => { await client.query(end); client.release(); };
  }

  it("makes exactly one call of the two, with one time, and tells both", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const reply = await yes(b!, id);
    const view = TalkCallView.parse(reply.json());
    expect([reply.statusCode, reply.headers["cache-control"]]).toEqual([200, "private, no-store"]);
    expect(view).toMatchObject({ requestId: id, caller: a!.accountId, callee: b!.accountId, language: "en",
      state: "accepted", acceptedByThisSession: true });
    const rows = await calls(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: view.id, kind: "practice", room_sid: "RM_test" });
    const session = (await run("SELECT token_hash FROM sessions WHERE account_id = $1", b!.accountId)).rows[0]!;
    expect(isAcceptingSession(rows[0]!.accept_session_digest, view.id, session.token_hash)).toBe(true);
    expect((await run(`SELECT c.created_at = r.closed_at AND c.accepted_at = r.closed_at AS one,
      c.planned_end_at - c.created_at = interval '30 minutes' AS half FROM calls c
      JOIN talk_requests r ON r.id = c.talk_request_id WHERE r.id = $1`, id)).rows).toEqual([{ one: true, half: true }]);
    const two = [a!.accountId, b!.accountId].sort();
    const told = (type: string, status?: string) => events.filter((event) => event.type === type
      && event.status === status && event.callId === view.id).map((event) => event.to).sort();
    await expect.poll(() => [told("talk.request.updated", "accepted"), told("call.accepted")]).toEqual([two, two]);
    expect(pushes).not.toHaveBeenCalled();
    expect(TalkRequest.parse((await get(`/v1/talk-requests/${id}`, a!)).json())).toMatchObject({ callId: view.id });
  });

  // Test 11. Also: the other open requests of the two end right after the yes, without the timer, and nobody else's.
  it("answers 503 while the room is not ready, and the same session's next yes gets the call", async () => {
    const [a, b, c, d, e] = await people(5);
    const id = await stored(a!, b!);
    const theirs = [await stored(c!, a!), await stored(b!, c!)];
    const elsewhere = await stored(d!, e!, { age: "2 minutes" });
    roomFails = 1;
    expect((await yes(b!, id)).statusCode).toBe(503);
    expect([await statusOf(id), (await calls(id)).length]).toEqual(["accepted", 1]);
    expect([await statusOf(theirs[0]!), await statusOf(theirs[1]!), await statusOf(elsewhere)])
      .toEqual(["withdrawn_call", "withdrawn_call", "pending"]);
    const [again, more] = [await yes(b!, id), await yes(b!, id)];
    expect([again.statusCode, again.json().id]).toEqual([200, (await calls(id))[0]!.id]);
    expect(more.json()).toEqual(again.json());
    expect((await run("SELECT room_sid FROM calls WHERE talk_request_id = $1", id)).rows).toEqual([{ room_sid: "RM_test" }]);
    expect((await yes(a!, id)).statusCode).toBe(404);
  });

  it("repeats a yes while somebody holds the row of the request", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
    expect((await yes(b!, id)).statusCode).toBe(200);
  });

  it.each<[string, (b: User, id: string) => Promise<User>]>([
    ["from another session", async (b) => {
      const token = `yr1_${"a".repeat(43)}`;
      await run(`INSERT INTO sessions (token_hash, account_id, expires_at)
        VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + interval '1 hour')`, token, b.accountId);
      return { ...b, sessionToken: token };
    }],
    ["after the call has ended", async (b, id) => {
      await run("UPDATE calls SET state = 'ended', ended_at = now(), end_kind = 'hangup' WHERE talk_request_id = $1", id);
      return b;
    }],
    ["after practice calls were switched off", async (b) => { await enable(false); return b; }],
    ["after the asker was barred", async (b, id) => {
      await run(`INSERT INTO call_kind_restrictions (account_id, kind)
        SELECT requester, 'practice' FROM talk_requests WHERE id = $1`, id);
      return b;
    }],
    ["after the asker was suspended", async (b, id) => {
      await run("UPDATE accounts SET status = 'suspended' WHERE id = (SELECT requester FROM talk_requests WHERE id = $1)", id);
      return b;
    }],
  ])("refuses a repeat %s", async (_, change) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    const reply = await yes(await change(b!, id), id);
    expect([reply.statusCode, reply.json()]).toEqual([409, { error: "conflict" }]);
  });

  it("answers the yes although the sweep of the two fails, and logs its word", async () => {
    const [a, b, c] = await people(3);
    const [id, other] = [await stored(a!, b!), await stored(c!, a!)];
    await run(`CREATE FUNCTION test_broken() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.status = 'withdrawn_call' THEN RAISE 'test_broken'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER test_broken BEFORE UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_broken()`);
    try {
      expect((await yes(b!, id)).statusCode).toBe(200);
      await expect.poll(() => lines).toContain('{"error":"talk_sweep_failed"}\n');
      expect(await statusOf(other)).toBe("pending");
    } finally {
      await run("DROP TRIGGER test_broken ON talk_requests; DROP FUNCTION test_broken()");
    }
  });

  // Test 10: the late yes.
  const holdRow = (id: string) =>
    s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
  const overdue = (id: string) => s.until("its time is over", async () =>
    (await run("SELECT expires_at < clock_timestamp() AS over FROM talk_requests WHERE id = $1", id)).rows[0]!.over);

  it("judges the time after it has the row", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "59 seconds" });
    const holder = await holdRow(id);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await overdue(id);
    await enable(false);
    await holder.release();
    expect((await saying.promise).json()).toEqual({ error: "conflict" });
    expect(await statusOf(id)).toBe("expired");
  });

  it("makes the call of a yes that was in time, although it commits later: nobody reads `closed` before", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "58500 milliseconds" });
    const key = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(777, hashtext(current_schema()))"]);
    const slow = s.role("slow_yes");
    const saying = await s.park(slow, () => yes(b!, id, slow));
    await overdue(id);
    expect((await get(`/v1/talk-requests/${id}`, a!)).json()).toMatchObject({ status: "pending" });
    await key.release();
    expect((await saying.promise).statusCode).toBe(200);
    expect(await statusOf(id)).toBe("accepted");
  });

  it("keeps the time of its first read when the insert waited past the end", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "58500 milliseconds" });
    const end = await otherCall(b!);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await overdue(id);
    await end("ROLLBACK");
    expect((await saying.promise).statusCode).toBe(200);
  });

  it("answers 404 to all but the person asked, and conflict after another end", async () => {
    const [a, b, c] = await people(3);
    const [id, held] = [await stored(a!, b!), await stored(c!, b!, { held: true })];
    const replies = [await yes(a!, id), await yes(c!, id), await yes(b!, held), await yes(b!, newOpaqueId("treq"))];
    expect(replies.map((reply) => reply.statusCode)).toEqual([404, 404, 404, 404]);
    expect(new Set(replies.map(bareReply)).size).toBe(1);
    for (const status of ["declined", "cancelled", "withdrawn_block"]) {
      const [x, y] = await people(2);
      const ended = await yes(y!, await stored(x!, y!, { status }));
      expect([ended.statusCode, ended.json()]).toEqual([409, { error: "conflict" }]);
    }
  });

  type Change = (a: User, b: User) => Promise<unknown>;
  const REFUSED: [string, string, Change][] = [
    ["practice calls are off", "practice_off", () => enable(false)],
    ["B is barred", "practice_off", (_, b) => bar(b)],
    ["B has no confirmed email", "email_not_confirmed", (_, b) => set(b, "email_confirmed_at = NULL")],
    ["B is in a call", "conflict", (_, b) => inCall(b)],
    ["A is barred", "not_available", (a) => bar(a)],
    ["A is suspended", "not_available", (a) => set(a, "status = 'suspended'")],
    ["A has no confirmed email", "not_available", (a) => set(a, "email_confirmed_at = NULL")],
    ["A is not declared adult", "not_available", (a) => set(a, "declared_adult = false")],
    ["B is not declared adult", "not_available", (_, b) => set(b, "declared_adult = false")],
    ["B blocked A", "not_available", (a, b) => run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", b.accountId, a.accountId)],
    ["A has no sign-in", "not_available", (a) => signOut(a)],
    ["A dropped the language", "not_available", (a) => set(a, "languages = '{fr}'")],
    ["B dropped the language", "not_available", (_, b) => set(b, "languages = '{fr}'")],
    ["A is in a call", "not_available", (a) => inCall(a)],
  ];
  // Step 6 reads the facts again: each of them, changed while the insert waited (F-T-041-2072, design test 10b).
  const REREAD = REFUSED.filter(([name]) => !name.endsWith("in a call"));
  it.each(REFUSED)("refuses when %s with %s, leaves the request open, and the asker reads nothing", async (_, word, make) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await make(a!, b!);
    const reads = async () => (await Promise.all([get(`/v1/talk-requests/${id}`, a!), get("/v1/talk-requests", a!),
      get("/v1/me/practice", a!)])).map(bareReply);
    const before = await reads();
    const reply = await yes(b!, id);
    expect([reply.statusCode, reply.json()]).toEqual([409, { error: word }]);
    expect([await statusOf(id), await calls(id), events]).toEqual(["pending", [], []]);
    expect(await reads()).toEqual(before);
  });

  it("accepts from somebody without a sign-in who is a friend", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await run(`INSERT INTO friendships (id, account_a, account_b, since)
      VALUES ($1, LEAST($2, $3), GREATEST($2, $3), now())`, newOpaqueId("frnd"), a!.accountId, b!.accountId);
    await signOut(a!);
    expect((await yes(b!, id)).statusCode).toBe(200);
  });

  it("stores `expired` after its time, whatever else is true, and tells both once", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "2 minutes" });
    await enable(false);
    await set(b!, "email_confirmed_at = NULL");
    for (const reply of [await yes(b!, id), await yes(b!, id)]) {
      expect([reply.statusCode, reply.json()]).toEqual([409, { error: "conflict" }]);
    }
    expect([await statusOf(id), await calls(id)]).toEqual(["expired", []]);
    await expect.poll(() => events.map((event) => event.to).sort()).toEqual([a!.accountId, b!.accountId].sort());
  });

  const LIMITS = { TALK_REQUESTS_PER_DAY: 2, TALK_REQUESTS_PER_PERSON_PER_DAY: 1, TALK_OPEN_FOR_RECIPIENT: 1 };
  it.each([["as many as allowed", 1, 0, 200], ["one more than allowed", 2, 0, 409],
    ["one more to this person than allowed", 0, 1, 409]])(
    "takes a yes when the asker has made %s requests", async (_, others, same, status) => {
      s = scenario(LIMITS);
      const [a, b, c, d] = await people(4);
      const id = await stored(a!, b!);
      for (let i = 0; i < others; i += 1) await stored(a!, c!, { status: "declined" });
      for (let i = 0; i < same; i += 1) await stored(a!, b!, { status: "declined" });
      await stored(d!, b!);
      expect((await yes(b!, id)).statusCode).toBe(status);
    });

  it.each([["B", "conflict"], ["A", "not_available"]])("leaves everything when %s got into another call first", async (who, word) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const end = await otherCall(who === "A" ? a! : b!);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await end("COMMIT");
    const reply = await saying.promise;
    expect([reply.statusCode, reply.json()]).toEqual([409, { error: word }]);
    expect([await statusOf(id), await calls(id), events]).toEqual(["pending", [], []]);
  });

  it.each<[string, string, Change]>([...REREAD, ["B signed out", "unauthorized", (_, b) => signOut(b)]])(
    "makes no call when %s while the insert waited (%s)", async (_, word, change) => {
      const [a, b] = await people(2);
      const id = await stored(a!, b!);
      const end = await otherCall(b!);
      const role = s.role("yes");
      const saying = await s.park(role, () => yes(b!, id, role));
      await change(a!, b!);
      await end("ROLLBACK");
      const reply = await saying.promise;
      expect([reply.statusCode, reply.json()]).toEqual([word === "unauthorized" ? 401 : 409, { error: word }]);
      expect([await statusOf(id), await calls(id), events]).toEqual(["pending", [], []]);
    });

  // Steps 1 and 2: the keys before the row, and the row as it is after the waits.
  it("waits for a block's pair key before the row, and sees a cancel made meanwhile", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await s.hold(s.role("holder"), [[`SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq))
      FROM accounts WHERE id = ANY($1)`, [[a!.accountId, b!.accountId]]]]);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE id = $1", id);
    await holder.release();
    expect((await saying.promise).json()).toEqual({ error: "conflict" });
  });

  it("answers 404 when the request is deleted between the plain read and the row lock", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("DELETE FROM talk_requests WHERE id = $1", [id]);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await client.query("COMMIT");
    client.release();
    const reply = await saying.promise;
    expect([reply.statusCode, reply.json()]).toEqual([404, { error: "not_found" }]);
  });

  // A double tap: both yeses read `pending`. One makes the call and then its room; the other finds the call while the
  // room is on its way, is told to come again (503), and then gets the same call (F-T-041-2086).
  it("answers 503 to a second yes while the first makes the room, and then the same call", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const open = shutRoom();
    const holder = await holdRow(id);
    const [one, two] = [s.role("one"), s.role("two")];
    const first = await s.park(one, () => yes(b!, id, one));
    const second = await s.park(two, () => yes(b!, id, two));
    await holder.release();
    const early = await Promise.race([first.promise, second.promise]);
    expect([early.statusCode, early.json()]).toEqual([503, { error: "internal" }]);
    open();
    const both = [await first.promise, await second.promise];
    expect(both.map((reply) => reply.statusCode).sort()).toEqual([200, 503]);
    const again = await yes(b!, id);
    expect([again.statusCode, again.json().id]).toEqual([200, (await calls(id))[0]!.id]);
    expect(await calls(id)).toHaveLength(1);
  });

  // F-T-041-2071: the first yes has a limit of its own, far under the statement limit.
  it.each(["block", "closing"])("gives a yes up after its limit, and a %s that stood behind it is stored", async (by) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const end = await otherCall(b!);
    const role = s.role("yes");
    const other = s.role("other");
    const close = by === "closing" ? await callPeople(other.app, suite.pool).closing(a!) : undefined;
    const from = Date.now();
    const saying = await s.park(role, () => yes(b!, id, role));
    // The yes alone, from both sides: a longer limit loses a closing behind it, a shorter one gives up too early (2178).
    const gaveUp = saying.promise.then(() => Date.now() - from);
    const behind = await s.park(other, () => close ? againOn503(close)
      : s.send(other, "POST", "/v1/blocks", a!, { accountId: b!.accountId }));
    const reply = await saying.promise;
    expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
    expect(await gaveUp).toBeGreaterThan(2_500);
    expect(await gaveUp).toBeLessThan(4_000);
    expect((await behind.promise).statusCode).toBe(by === "block" ? 204 : 201);
    expect([await statusOf(id), await calls(id)]).toEqual([by === "block" ? "withdrawn_block" : "withdrawn_closed", []]);
    await end("ROLLBACK");
  });

  // F-T-041-2177: a repeat holds the pair key too, while it waits for the row of the call.
  it("gives a repeated yes up after the same limit, and a block that stood behind it is stored", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    const holder = await s.hold(s.role("holder"), [["SELECT 1 FROM calls WHERE talk_request_id = $1 FOR UPDATE", [id]]]);
    const [role, other] = [s.role("yes"), s.role("other")];
    const from = Date.now();
    const saying = await s.park(role, () => yes(b!, id, role));
    const gaveUp = saying.promise.then(() => Date.now() - from);
    const behind = await s.park(other, () => s.send(other, "POST", "/v1/blocks", a!, { accountId: b!.accountId }));
    const reply = await saying.promise;
    expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
    expect(await gaveUp).toBeGreaterThan(2_500);
    expect(await gaveUp).toBeLessThan(4_000);
    expect((await behind.promise).statusCode).toBe(204);
    await holder.release();
  });

  it("stores nothing for a yes that was given up, and takes it when the app asks again", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const end = await otherCall(b!);
    expect((await yes(b!, id)).statusCode).toBe(503);
    expect([await statusOf(id), await calls(id), events]).toEqual(["pending", [], []]);
    await end("ROLLBACK");
    expect((await yes(b!, id)).statusCode).toBe(200);
  });

  it("takes its pair key shared: a yes does not wait for another who holds it so", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await s.hold(s.role("holder"), [[`SELECT pg_advisory_xact_lock_shared(min(lock_seq), max(lock_seq))
      FROM accounts WHERE id = ANY($1)`, [[a!.accountId, b!.accountId]]]]);
    expect((await yes(b!, id)).statusCode).toBe(200);
  });

  // The clock of the row is ahead of the clock that judges: the end is never before the start.
  it("closes a request no earlier than it was made", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "-10 seconds" });
    expect((await yes(b!, id)).statusCode).toBe(200);
    expect((await run("SELECT closed_at = created_at AS same FROM talk_requests WHERE id = $1", id)).rows)
      .toEqual([{ same: true }]);
  });

  // Nobody is told before the COMMIT: here the COMMIT fails.
  it.each([["a yes", "1 second"], ["a yes to a request that ran out", "2 minutes"]])("tells nobody when %s is not committed",
    async (_, age) => {
      const [a, b] = await people(2);
      const id = await stored(a!, b!, { age });
      await run(`CREATE FUNCTION test_no_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no_commit'; END $$;
        CREATE CONSTRAINT TRIGGER test_no_commit AFTER UPDATE ON talk_requests DEFERRABLE INITIALLY DEFERRED
          FOR EACH ROW EXECUTE FUNCTION test_no_commit()`);
      try {
        expect((await yes(b!, id)).statusCode).toBe(500);
        await s.until("the reply is logged", async () => lines.length > 0);
        expect([await statusOf(id), await calls(id), events]).toEqual(["pending", [], []]);
      } finally {
        await run("DROP TRIGGER test_no_commit ON talk_requests; DROP FUNCTION test_no_commit()");
      }
    });

  // F-T-041-2074: the contract knows no `open` request yet, and the database does.
  it.each(["accept", "cancel", "decline"])("stores the end of a run-out row that the contract refuses, on %s", async (action) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "2 minutes", kind: "open" });
    const who = action === "cancel" ? a! : b!;
    const reply = await s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });
    expect([reply.statusCode, reply.json()]).toEqual([409, { error: "conflict" }]);
    expect(await statusOf(id)).toBe("expired");
    await expect.poll(() => lines).toContain('{"error":"talk_event_failed"}\n');
  });

  it("logs why it refused a yes and a repeat", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await enable(false);
    expect((await yes(b!, id)).statusCode).toBe(409);
    await expect.poll(() => lines.join("")).toContain("kind_disabled");
    await enable(true);
    expect((await yes(b!, id)).statusCode).toBe(200);
    await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", a!.accountId, b!.accountId);
    expect((await yes(b!, id)).statusCode).toBe(409);
    await expect.poll(() => lines.join("")).toContain('"blocked"');
  });

  it("refuses a repeat after the call's time is up, and stores the call as ended", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    await timeUp(id);
    expect((await yes(b!, id)).statusCode).toBe(409);
    expect((await calls(id))[0]).toMatchObject({ state: "ended", end_kind: "time_up" });
  });

  // The first attempt at the room got no clear answer. The time is up between the repeat and its room step.
  it("answers 503 when a repeat ends an over-time call whose room may still come", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    roomLost = true;
    expect((await yes(b!, id)).statusCode).toBe(503);
    const lock = "SELECT 1 FROM calls WHERE talk_request_id = $1 FOR UPDATE";
    const holder = await s.hold(s.role("holder"), [[lock, [id]]]);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    // Queued behind the repeat: it has the row between the repeat's transaction and the room step's.
    const late = await suite.pool.connect();
    await late.query("BEGIN");
    const locked = late.query(lock, [id]);
    await s.until("the clock is queued", async () => (await run(`SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query = $1`, lock)).rows[0]!.n === 1);
    await holder.release();
    await locked;
    await late.query(`UPDATE calls SET created_at = created_at - interval '1 hour',
      accepted_at = accepted_at - interval '1 hour', planned_end_at = planned_end_at - interval '1 hour'
      WHERE talk_request_id = $1`, [id]);
    await s.until("the room step waits for the row", async () => (await s.blockedBackends(role)).length > 0);
    await late.query("COMMIT");
    late.release();
    expect((await saying.promise).statusCode).toBe(503);
    expect((await calls(id))[0]).toMatchObject({ state: "ended" });
  });

  it("leaves a later request of the two alone on a repeat", async () => {
    const [a, b, c] = await people(3);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    const later = await stored(c!, a!, { age: "2 minutes" });
    expect((await yes(b!, id)).statusCode).toBe(200);
    expect(await statusOf(later)).toBe("pending");
  });

  it("answers 401 to a repeat whose sign-in ended while it waited", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    expect((await yes(b!, id)).statusCode).toBe(200);
    await s.hold(s.role("holder"), [["SELECT 1 FROM calls WHERE talk_request_id = $1 FOR UPDATE", [id]]])
      .then(async (holder) => {
        const role = s.role("yes");
        const saying = await s.park(role, () => yes(b!, id, role));
        await signOut(b!);
        await holder.release();
        expect((await saying.promise).statusCode).toBe(401);
      });
  });

  it("ends the other requests of the two when making the room throws", async () => {
    const [a, b, c] = await people(3);
    const [id, other] = [await stored(a!, b!), await stored(c!, a!)];
    await run(`CREATE FUNCTION test_no_room() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no_room'; END $$;
      CREATE TRIGGER test_no_room BEFORE INSERT ON room_provisioning FOR EACH ROW EXECUTE FUNCTION test_no_room()`);
    try {
      expect((await yes(b!, id)).statusCode).toBe(500);
      expect(await statusOf(other)).toBe("withdrawn_call");
    } finally {
      await run("DROP TRIGGER test_no_room ON room_provisioning; DROP FUNCTION test_no_room()");
    }
  });
});
