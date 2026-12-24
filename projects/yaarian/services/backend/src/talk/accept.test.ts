// T-041 S6c1a (design sections 5, 9 and 12: tests 9, 10c and step 6 of 10b): saying yes. Orders are forced with locks.
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkCallView, TalkRequest } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { isAcceptingSession } from "../calls/accept-session.js";
import { Delivery } from "../delivery.js";
import { idleMedia, PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { RoomCreateNotSent } from "../rooms/media.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { bareReply } from "../test-talk-bare.js";

describe.skipIf(skipDbTests)("saying yes to a practice request (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; type: string; status?: string; callId?: string | undefined }>;
  let pushes: ReturnType<typeof vi.fn<() => void>>;
  let roomFails = 0;
  const media = { ...idleMedia, open: async () => {
    if (roomFails-- > 0) throw new RoomCreateNotSent();
    return "RM_test";
  } };
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  const enable = (on: boolean) => run("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", on);

  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  let scenarios = 0;
  const scenario = (limits: object = {}) =>
    new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, limits, media);
  beforeEach(async () => {
    await enable(true);
    [events, roomFails, pushes, s] = [[], 0, vi.fn<() => void>(), scenario()];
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
  async function stored(from: User, to: User, over: { held?: boolean; age?: string; status?: string } = {}) {
    const { held = false, age = "1 second", status = "pending" } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, status, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $7::text, $5,
      now() - $6::interval, now() - $6::interval + interval '1 minute', CASE WHEN $7::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, held, randomUUID(), age, status);
    return id;
  }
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

  it("answers 503 while the room is not ready: the call stands, and a second yes is a conflict", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    roomFails = 1;
    expect((await yes(b!, id)).statusCode).toBe(503);
    expect([await statusOf(id), (await calls(id)).length]).toEqual(["accepted", 1]);
    expect((await yes(b!, id)).json()).toEqual({ error: "conflict" });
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
  it.each([["as many as allowed", 1, 200], ["one more than allowed", 2, 409]])(
    "takes a yes when the asker has made %s requests", async (_, others, status) => {
      s = scenario(LIMITS);
      const [a, b, c, d] = await people(4);
      const id = await stored(a!, b!);
      for (let i = 0; i < others; i += 1) await stored(a!, c!, { status: "declined" });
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

  it.each<[string, number, string, Change]>([
    ["practice calls were switched off", 409, "practice_off", () => enable(false)],
    ["B signed out", 401, "unauthorized", (_, b) => signOut(b)],
    ["A was suspended", 409, "not_available", (a) => set(a, "status = 'suspended'")],
  ])("makes no call when %s while the insert waited", async (_, status, word, change) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const end = await otherCall(b!);
    const role = s.role("yes");
    const saying = await s.park(role, () => yes(b!, id, role));
    await change(a!, b!);
    await end("ROLLBACK");
    const reply = await saying.promise;
    expect([reply.statusCode, reply.json()]).toEqual([status, { error: word }]);
    expect([await statusOf(id), await calls(id)]).toEqual(["pending", []]);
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

  it("lets one of two yeses that waited for the row make the call", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
    const [one, two] = [s.role("one"), s.role("two")];
    const first = await s.park(one, () => yes(b!, id, one));
    const second = await s.park(two, () => yes(b!, id, two));
    await holder.release();
    const [x, y] = [await first.promise, await second.promise];
    expect([x.statusCode, y.statusCode, y.json()]).toEqual([200, 409, { error: "conflict" }]);
    expect(await calls(id)).toHaveLength(1);
  });
});
