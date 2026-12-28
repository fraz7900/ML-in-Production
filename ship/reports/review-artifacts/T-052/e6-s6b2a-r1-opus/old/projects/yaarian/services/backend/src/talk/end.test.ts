// T-041 S6b1 (design sections 5, 9, 10 and 12: tests 3, 7, 12 and 14 as far as they are about these ends): "not now",
// cancel and the sweep. Orders are forced with locks and seen in pg_locks. A role whose name starts with `slow` waits,
// while it writes the end of a request and so holds its row, for the key that the test holds (a trigger of this suite).
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { Delivery } from "../delivery.js";
import { idleMedia, PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { capturedLog } from "../test-log-lines.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { bareReply as bare, bareText } from "../test-talk-bare.js";
import { sweepTalkRequests } from "./end.js";

vi.mock("../auth/deadline.js", async (original) => (await import("../test-create-budget.js")).longerCreate(original));

describe.skipIf(skipDbTests)("how a practice request ends without a call (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; id: string; status: string; request: string }>;
  let pushes: ReturnType<typeof vi.fn<(...args: unknown[]) => void>>;
  const logged = capturedLog();
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // The key is this suite's own: another run of it must not meet it (F-T-041-2045).
    await run(`CREATE FUNCTION test_park_end() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN
        PERFORM pg_advisory_xact_lock(777, hashtext(current_schema())); END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER test_park_end BEFORE UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park_end()");
  }, 60_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  // A prefix for each test, so that the limit of registrations for each minute counts one test only.
  let scenarios = 0;
  beforeEach(() => {
    s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }, {}, undefined, logged.log);
    events = [];
    pushes = vi.fn<(...args: unknown[]) => void>();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "talk.request.updated") {
        events.push(...accounts.map((to) => ({ to, id: body.request.id, status: body.request.status,
          request: bareText(JSON.stringify(body.request)) })));
      }
      return send.call(this, accounts, body, ...rest);
    });
    vi.spyOn(Delivery.prototype, "standard").mockImplementation((...args) => { pushes(...args); });
    vi.spyOn(Delivery.prototype, "voip").mockImplementation((...args) => { pushes(...args); });
  });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  // A stored request of one minute, `age` old.
  // `kind` `open` is a row that the database takes and the contract refuses.
  async function stored(from: User, to: User, over: { held?: boolean; age?: string; kind?: string } = {}) {
    const { held = false, age = "1 second", kind = "practice" } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, idempotency_key,
      created_at, expires_at) VALUES ($1, $7, $2, $3, 'en', 'practice_short', $4, $5,
      now() - $6::interval, now() - $6::interval + interval '1 minute')`,
    id, from.accountId, to.accountId, held, randomUUID(), age, kind);
    return id;
  }
  // A practice call, accepted `ago` before now, of `who` with a new person; `who` made it or was asked.
  const inCall = async (who: User, ago = "10 seconds", role: "caller" | "callee" = "caller") => {
    const [other] = await people(1);
    const at = (await run("SELECT clock_timestamp() - $1::interval AS at", ago)).rows[0]!.at as Date;
    const two = role === "caller" ? [who, other!] as const : [other!, who] as const;
    await seedPracticeCall(suite.pool, two[0].accountId, two[1].accountId, { createdAt: at, acceptedAt: at });
  };
  const statusOf = async (id: string) =>
    (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0]!.status as string;
  const act = (who: User | undefined, id: string, action: string, role: Role = s.role("act")) =>
    s.send(role, "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });
  const get = (url: string, who: User) => s.send(s.role("read"), "GET", url, who);
  const sweep = (role: Role = s.role("sweep")) =>
    sweepTalkRequests({ pool: role.pool, delivery: new Delivery(undefined) } as unknown as Services);
  const told = (id: string) => events.filter((event) => event.id === id).map((event) => event.to).sort();
  const both = (a: User, b: User) => [a.accountId, b.accountId].sort();
  const holdRow = (id: string) =>
    s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
  const holdKey = () => s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(777, hashtext(current_schema()))"]);
  // A COMMIT that fails after the end of a request was written.
  async function failingCommit(check: () => Promise<void>) {
    await run(`CREATE FUNCTION test_no_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'test_no_commit'; END $$;
      CREATE CONSTRAINT TRIGGER test_no_commit AFTER UPDATE ON talk_requests DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION test_no_commit()`);
    try { await check(); } finally {
      await run("DROP TRIGGER test_no_commit ON talk_requests; DROP FUNCTION test_no_commit()");
    }
  }
  async function parkFor<T>(role: Role, request: () => Promise<T>, kind: string, behind?: Role) {
    const handle = s.start(request);
    let seen: string[] = [];
    try {
      await s.until(`${role.name} waits for ${kind}`, async () => {
        if (handle.done) throw new Error(`${role.name} finished before it waited`);
        const waits = (await run(`SELECT l.locktype FROM pg_locks l JOIN pg_stat_activity a USING (pid)
          WHERE NOT l.granted AND a.application_name = $1`, role.appName)).rows.map((row) => row.locktype as string);
        if (waits.length > 0) seen = waits;
        return waits.length === 1 && waits[0] === kind && (!behind || (await s.blockedBackends(role, behind)).length > 0);
      });
    } catch (cause) {
      throw new Error(`${role.name} expected ${kind}; last saw ${JSON.stringify(seen)}`, { cause });
    }
    return handle;
  }
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  it.each([["decline", "declined", "closed", 1], ["cancel", "cancelled", "cancelled", 0]] as const)(
    "%s stores the end, tells both once, and answers its own repeat again", async (action, status, shown, by) => {
      const pair = await people(2);
      const [a, b] = [pair[0]!, pair[1]!];
      const id = await stored(a, b);
      const reply = await act(pair[by]!, id, action);
      expect(TalkRequest.parse(reply.json())).toMatchObject({ id, status: shown });
      expect([reply.statusCode, reply.headers["cache-control"]]).toEqual([200, "private, no-store"]);
      const row = (await run("SELECT status, closed_at >= created_at AS closed FROM talk_requests WHERE id = $1", id)).rows[0];
      expect(row).toEqual({ status, closed: true });
      await expect.poll(() => told(id)).toEqual(both(a, b));
      const again = await act(pair[by]!, id, action);
      expect([again.statusCode, again.json()]).toEqual([200, reply.json()]);
      const other = action === "decline" ? await act(a, id, "cancel") : await act(b, id, "decline");
      expect([other.statusCode, other.json()]).toEqual([409, { error: "conflict" }]);
      expect([await statusOf(id), told(id).length, pushes.mock.calls.length]).toEqual([status, 2, 0]);
    });

  it.each(["expired", "withdrawn_call", "withdrawn_block"])("answers conflict to both after a %s end", async (status) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await run("UPDATE talk_requests SET status = $2, closed_at = now() WHERE id = $1", id, status);
    for (const reply of [await act(b!, id, "decline"), await act(a!, id, "cancel")]) {
      expect([reply.statusCode, reply.json()]).toEqual([409, { error: "conflict" }]);
    }
    expect([await statusOf(id), told(id)]).toEqual([status, []]);
  });

  it("refuses in its order, and says 404 in one way to everybody who has no such action", async () => {
    const [a, b, stranger] = await people(3);
    const id = await stored(a!, b!);
    const statuses = async (replies: Array<ReturnType<typeof act>>) => (await Promise.all(replies)).map((r) => r.statusCode);
    expect(await statuses([act(undefined, id, "cancel"), act(undefined, "x", "cancel")])).toEqual([401, 401]);
    const mismatch = s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, a,
      { requestId: newOpaqueId("treq"), action: "cancel" });
    expect(await statuses([act(a, "x", "cancel"), mismatch, act(b, id, "ignore")])).toEqual([400, 400, 400]);
    const none = [await act(stranger, id, "cancel"), await act(stranger, id, "decline"), await act(a, id, "decline"),
      await act(b, id, "cancel"), await act(a, newOpaqueId("treq"), "cancel")];
    expect([none[0]!.statusCode, none[0]!.json()]).toEqual([404, { error: "not_found" }]);
    expect(new Set(none.map(bare)).size).toBe(1);
    expect([await statusOf(id), told(id)]).toEqual(["pending", []]);
  });

  it("allows thirty actions in a minute", async () => {
    const [a] = await people(1);
    const replies = [];
    for (let i = 0; i < 31; i += 1) replies.push((await act(a, newOpaqueId("treq"), "cancel")).statusCode);
    expect(replies).toEqual([...Array<number>(30).fill(404), 429]);
  });

  it.each([["decline", 1], ["cancel", 0]] as const)(
    "stores `expired` for a %s after its time, tells both once and answers conflict", async (action, by) => {
      const pair = await people(2);
      const id = await stored(pair[0]!, pair[1]!, { age: "2 minutes" });
      for (const reply of [await act(pair[by]!, id, action), await act(pair[by]!, id, action)]) {
        expect([reply.statusCode, reply.json()]).toEqual([409, { error: "conflict" }]);
      }
      expect(await statusOf(id)).toBe("expired");
      await expect.poll(() => told(id)).toEqual(both(pair[0]!, pair[1]!));
    });

  it("judges the time after the row is locked", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "59 seconds" });
    const holder = await holdRow(id);
    const role = s.role("act");
    const acting = await parkFor(role, () => act(a!, id, "cancel", role), "transactionid");
    await s.until("its time is over", async () =>
      (await run("SELECT expires_at < clock_timestamp() AS over FROM talk_requests WHERE id = $1", id)).rows[0]!.over);
    await holder.release();
    expect((await acting.promise).statusCode).toBe(409);
    expect(await statusOf(id)).toBe("expired");
  });

  it.each([
    ["signed out", "DELETE FROM sessions WHERE account_id = $1", 401],
    ["was suspended", "UPDATE accounts SET status = 'suspended' WHERE id = $1", 403],
    ["let the sign-in run out", "UPDATE sessions SET expires_at = clock_timestamp() WHERE account_id = $1", 401],
  ])("ends nothing for somebody who %s while the action waited", async (_, lose, status) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await holdRow(id);
    const role = s.role("act");
    const acting = await s.park(role, () => act(a!, id, "cancel", role));
    await run(lose, a!.accountId);
    await holder.release();
    expect((await acting.promise).statusCode).toBe(status);
    expect([await statusOf(id), told(id)]).toEqual(["pending", []]);
  });

  // A block holds the pair key while it writes: an action waits there, and takes no row before.
  it("takes the keys of the two before the row", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await s.hold(s.role("holder"), [[`SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq))
      FROM accounts WHERE id = ANY($1)`, [[a!.accountId, b!.accountId]]]]);
    const role = s.role("act");
    const acting = await parkFor(role, () => act(a!, id, "cancel", role), "advisory");
    await expect(run("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE NOWAIT", id)).resolves.toBeDefined();
    await holder.release();
    expect((await acting.promise).statusCode).toBe(200);
  });

  it.each([
    ["an action", async (a: User, id: string) => { expect((await act(a, id, "cancel")).statusCode).toBe(500); }],
    ["the sweep", async () => { await expect(sweep()).rejects.toThrow("test_no_commit"); }],
  ])("tells nothing of an end by %s whose COMMIT fails", async (_, end) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "5 seconds" });
    await inCall(a!);
    await failingCommit(() => end(a!, id));
    expect([await statusOf(id), told(id)]).toEqual(["pending", []]);
  });

  it("ends a row that the contract refuses without its event, and the others with theirs", async () => {
    const [a, b, c, d] = await people(4);
    const odd = await stored(a!, b!, { age: "2 minutes", kind: "open" });
    const good = await stored(c!, d!, { age: "2 minutes" });
    logged.skip();
    await s.role("setup").app.ready();
    const refused = vi.fn<() => void>();
    await sweepTalkRequests({ pool: s.role("sweep").pool,
      delivery: new Delivery(undefined, undefined, refused) } as unknown as Services);
    expect([await statusOf(odd), await statusOf(good), refused.mock.calls.length]).toEqual(["expired", "expired", 1]);
    await expect.poll(() => [told(odd), told(good)]).toEqual([[], both(c!, d!)]);
  });

  it("lets one of `not now` and cancel end a request that both want to end", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    const holder = await holdRow(id);
    const [no, back] = [s.role("decline"), s.role("cancel")];
    const declining = await s.park(no, () => act(b!, id, "decline", no));
    const cancelling = await s.park(back, () => act(a!, id, "cancel", back));
    await holder.release();
    expect([(await declining.promise).statusCode, (await cancelling.promise).statusCode]).toEqual([200, 409]);
    await expect.poll(() => told(id)).toEqual(both(a!, b!));
    expect(await statusOf(id)).toBe("declined");
  });

  // Test 3: the person asked learns nothing of a held request, however it ends. They ask the asker in the meantime.
  const ENDINGS: [string, (a: User, id: string) => Promise<unknown>, { age?: string }][] = [
    ["not ended", async () => undefined, {}],
    ["cancelled", (a, id) => act(a, id, "cancel"), {}],
    ["run out at an action", (a, id) => act(a, id, "cancel"), { age: "2 minutes" }],
    ["run out in the sweep", () => sweep(), { age: "2 minutes" }],
    ["closed by the sweep for a call", async (a) => { await inCall(a); await sweep(); }, {}],
  ];
  it.each(ENDINGS)("never shows or tells the person asked a held request that is %s", async (_, end, over) => {
    const [a, b] = await people(2);
    const held = await stored(a!, b!, { held: true, ...over });
    const own = await stored(b!, a!);
    await end(a!, held);
    const list = (await get("/v1/talk-requests", b!)).json<{ items: TalkRequest[] }>().items;
    expect(list.map((item) => item.id).filter((id) => id !== own)).toEqual([]);
    const unknown = newOpaqueId("treq");
    const replies = async (id: string) =>
      [await get(`/v1/talk-requests/${id}`, b!), await act(b!, id, "decline"), await act(b!, id, "cancel"),
        await act(b!, id, "accept")].map(bare);
    expect(await replies(held)).toEqual(await replies(unknown));
    expect(told(held).filter((account) => account === b!.accountId)).toEqual([]);
  });

  it("tells the asker alone when a held request ends", async () => {
    const [a, b, c, d] = await people(4);
    const [cancelled, swept] = [await stored(a!, b!, { held: true }), await stored(c!, d!, { held: true, age: "2 minutes" })];
    await act(a!, cancelled, "cancel");
    await sweep();
    await expect.poll(() => [told(cancelled), told(swept)]).toEqual([[a!.accountId], [c!.accountId]]);
  });

  it("lets the asker read `not now` and no answer alike, except for the time", async () => {
    const read = async (end: (b: User, id: string) => Promise<unknown>, age: string) => {
      const [a, b] = await people(2);
      const id = await stored(a!, b!, { age });
      await end(b!, id);
      await expect.poll(() => told(id)).toEqual(both(a!, b!));
      const replies = [await get(`/v1/talk-requests/${id}`, a!), await get("/v1/talk-requests", a!),
        await get("/v1/me/practice", a!), await act(a!, id, "cancel")];
      return [...replies.map(bare), ...events.filter((event) => event.id === id).map((event) => event.request)];
    };
    expect(await read((b, id) => act(b, id, "decline"), "1 second")).toEqual(await read(() => sweep(), "2 minutes"));
  });

  // Test 12. All in one pass. Who is in a call, and whether that call was accepted before or after the request was made.
  it("closes in one pass what is over or can no longer lead to a call", async () => {
    const calls = callPeople(s.role("setup").app, suite.pool);
    const made = async (held: boolean, whose: "asker" | "asked" | "nobody", ago: string, age = "5 seconds") => {
      const [a, b] = await people(2);
      const id = await stored(a!, b!, { held, age });
      if (whose !== "nobody") await inCall(whose === "asker" ? a! : b!, ago);
      return id;
    };
    const rows: [string, string][] = [
      // B was in a call when asked: a held one stays, so that its end does not say so. A shown one never starts so.
      [await made(true, "asked", "10 seconds"), "pending"],
      [await made(false, "asked", "10 seconds"), "withdrawn_call"],
      [await made(true, "asked", "1 second"), "withdrawn_call"],
      [await made(false, "asked", "1 second"), "withdrawn_call"],
      // On the asker's side there is no comparison.
      [await made(true, "asker", "10 seconds"), "withdrawn_call"],
      [await made(false, "asker", "10 seconds"), "withdrawn_call"],
      [await made(true, "asker", "1 second"), "withdrawn_call"],
      [await made(false, "asked", "1 second", "2 minutes"), "expired"],
      [await made(true, "nobody", "1 second", "2 minutes"), "expired"],
      [await made(false, "nobody", "1 second"), "pending"],
    ];
    // The person was asked in the call that they are in now, whichever side of the request they are on.
    for (const side of ["asker", "asked"] as const) {
      const [a, b] = await people(2);
      rows.push([await stored(a!, b!, { age: "5 seconds" }), "withdrawn_call"]);
      await inCall(side === "asker" ? a! : b!, "1 second", "callee");
    }
    // A friend call closes requests too, for its caller and for the person it rang.
    for (const side of ["caller", "callee"] as const) {
      const friend = await calls.friendCall("accepted");
      await run("UPDATE accounts SET profile_set = true WHERE id = $1", friend[side].accountId);
      const [other] = await people(1);
      rows.push([await stored(friend[side] as User, other!, { age: "5 seconds" }), "withdrawn_call"]);
    }
    // A call that has ended, and a ring that nobody has accepted, close nothing.
    const [a, b] = await people(2);
    rows.push([await stored(a!, b!, { age: "5 seconds" }), "pending"]);
    await seedPracticeCall(suite.pool, a!.accountId, (await people(1))[0]!.accountId,
      { state: "ended", endedAt: new Date(), endKind: "hangup" });
    const ringing = await calls.friendCall("ringing");
    const [ringer, other] = [ringing.caller, (await people(1))[0]!];
    await run("UPDATE accounts SET profile_set = true WHERE id = $1", ringer.accountId);
    rows.push([await stored(ringer as User, other, { age: "5 seconds" }), "pending"]);
    // The friendships of the calls above have their own pushes, which follow their replies.
    await pause(500);
    pushes.mockClear();
    await sweep();
    expect(await Promise.all(rows.map(async ([id]) => statusOf(id)))).toEqual(rows.map(([, status]) => status));
    await expect.poll(() => rows.every(([id, status]) => (told(id).length > 0) === (status !== "pending"))).toBe(true);
    expect(pushes).not.toHaveBeenCalled();
    // Test 14: nobody who has a request is without a saved profile.
    expect((await run(`SELECT count(*)::int AS n FROM talk_requests r JOIN accounts a ON a.id IN (r.requester, r.recipient)
      WHERE NOT a.profile_set`)).rows[0]!.n).toBe(0);
  });

  it("closes at most 100 in one pass", async () => {
    await sweep();
    const [b] = await people(1);
    await run(`INSERT INTO accounts (id, handle, declared_adult, terms_version, status)
      SELECT 'acct_many' || lpad(n::text, 18, '0'), 'many' || n, true, '2026-12-16', 'active' FROM generate_series(1, 101) n`);
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
      SELECT 'treq_many' || lpad(n::text, 18, '0'), 'practice', 'acct_many' || lpad(n::text, 18, '0'), $1, 'en',
        'practice_short', gen_random_uuid()::text, now() - interval '2 minutes', now() - interval '1 minute'
      FROM generate_series(1, 101) n`, b!.accountId);
    const left = async () => Number((await run("SELECT count(*) FROM talk_requests WHERE status = 'pending' AND recipient = $1",
      b!.accountId)).rows[0]!.count);
    await sweep();
    expect(await left()).toBe(1);
    await sweep();
    expect(await left()).toBe(0);
  });

  it("does not wait for a row that somebody holds, and takes it a pass later", async () => {
    const [a, b, c, d] = await people(4);
    const [locked, free] = [await stored(a!, b!, { age: "2 minutes" }), await stored(c!, d!, { age: "2 minutes" })];
    const holder = await holdRow(locked);
    await sweep();
    expect([await statusOf(locked), await statusOf(free)]).toEqual(["pending", "expired"]);
    await holder.release();
    await sweep();
    expect(await statusOf(locked)).toBe("expired");
  });

  it("skips a row that a cancel is writing", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "5 seconds" });
    await inCall(a!);
    const key = await holdKey();
    const role = s.role("slow_cancel");
    const cancelling = await s.park(role, () => act(a!, id, "cancel", role));
    await sweep();
    expect(cancelling.done).toBe(false);
    await key.release();
    expect((await cancelling.promise).statusCode).toBe(200);
    await expect.poll(() => told(id)).toEqual(both(a!, b!));
    expect(await statusOf(id)).toBe("cancelled");
  });

  it("makes an action wait for the sweep that is writing its row, and refuses it then", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "5 seconds" });
    await inCall(b!, "1 second");
    const key = await holdKey();
    const slow = s.role("slow_sweep");
    const sweeping = await s.park(slow, () => sweep(slow));
    const role = s.role("act");
    const acting = await parkFor(role, () => act(a!, id, "cancel", role), "transactionid", slow);
    await key.release();
    await sweeping.promise;
    expect((await acting.promise).statusCode).toBe(409);
    expect(await statusOf(id)).toBe("withdrawn_call");
  });

  // Test 7: the create waits for the asker's old request, whose end another is writing. It goes on within its 2 seconds,
  // and what has changed during the wait counts. (An old request whose time is not over refuses the create before any wait.)
  const WRITERS: [string, (a: User, c: User, id: string, role: Role) => Promise<unknown>][] = [
    ["a cancel", (a, _, id, role) => act(a, id, "cancel", role)],
    ["a `not now`", (_, c, id, role) => act(c, id, "decline", role)],
    ["the sweep", (_, __, ___, role) => sweep(role)],
  ];
  it.each(WRITERS)("lets a create go on that waited for %s", async (_, write) => {
    const [a, b, c] = await people(3);
    const old = await stored(a!, c!, { age: "2 minutes" });
    const key = await holdKey();
    const slow = s.role("slow_end");
    const writing = await s.park(slow, () => write(a!, c!, old, slow));
    const role = s.role("ask");
    const asking = await parkFor(role, () => s.send(role, "POST", "/v1/talk-requests", a!, { kind: "practice",
      language: "en", promptId: "practice_short", to: b!.accountId, idempotencyKey: randomUUID() }), "transactionid", slow);
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", b!.accountId);
    await pause(300);
    await key.release();
    await writing.promise;
    const made = await asking.promise;
    expect(made.statusCode).toBe(201);
    expect(await statusOf(old)).toBe("expired");
    expect((await run("SELECT held FROM talk_requests WHERE id = $1", made.json().id)).rows[0]!.held).toBe(true);
  });

  // The real timer: each sweep has its own catch and its own word, so that the other one still runs.
  async function timed(broken: "calls" | "talk_requests", check: (lines: string[]) => Promise<void>) {
    await run(`CREATE FUNCTION test_broken() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_query() LIKE '%${broken === "calls" ? "ring_expires_at <=" : "WITH t AS MATERIALIZED"}%' THEN
        RAISE EXCEPTION 'test_broken'; END IF;
      RETURN NULL; END $$`);
    await run(`CREATE TRIGGER test_broken BEFORE UPDATE ON ${broken} FOR EACH STATEMENT EXECUTE FUNCTION test_broken()`);
    const lines: string[] = [];
    // The sweep of requests belongs to the pool of the maintenance loops, not to the one of the requests (F-T-041-2025).
    const maintenance = s.role("maintenance").pool;
    await run(`CREATE FUNCTION test_pool() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') NOT LIKE 't029\\_maintenance%' THEN RAISE 'test_pool'; END IF;
      RETURN NEW; END $$;
      CREATE TRIGGER test_pool BEFORE UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_pool()`);
    // A start waits for the migrations' key, which every suite of the database shares: try again (F-T-041-2026).
    const start = async () => {
      for (let tries = 1; ; tries++) {
        const app = buildApp({ config: suite.config, redisPrefix: `${suite.redisPrefix}timer`, media: idleMedia,
          pools: { foreground: suite.pool, delivery: suite.pool, preAuth: suite.pool, maintenance },
          maintenance: true, log: (line) => { lines.push(line); } });
        try { await app.ready(); return app; } catch (error) {
          await app.close();
          if (tries === 3 || (error as { code?: string }).code !== "AVV_ERR_PLUGIN_EXEC_TIMEOUT") throw error;
        }
      }
    };
    let app: Awaited<ReturnType<typeof start>> | undefined;
    try {
      app = await start();
      await check(lines);
    } finally {
      await app?.close();
      await run(`DROP TRIGGER test_broken ON ${broken}; DROP FUNCTION test_broken();
        DROP TRIGGER test_pool ON talk_requests; DROP FUNCTION test_pool()`);
    }
  }

  it("ends requests while the ring sweep fails, which is in the log with its own word", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "2 minutes" });
    await timed("calls", async (lines) => {
      await expect.poll(() => statusOf(id), { timeout: 10_000 }).toBe("expired");
      expect(lines).toContain('{"error":"ring_sweep_failed"}\n');
      expect(lines.join("")).not.toContain("talk_sweep_failed");
    });
  });

  it("ends rings while the sweep of requests fails, which is in the log with its own word", async () => {
    const ringing = await callPeople(s.role("setup").app, suite.pool).friendCall("ringing");
    await run("UPDATE calls SET ring_expires_at = clock_timestamp() WHERE id = $1", ringing.id);
    await timed("talk_requests", async (lines) => {
      await expect.poll(async () => (await run("SELECT state FROM calls WHERE id = $1", ringing.id)).rows[0]!.state,
        { timeout: 10_000 }).toBe("expired");
      await expect.poll(() => lines, { timeout: 10_000 }).toContain('{"error":"talk_sweep_failed"}\n');
      expect(lines.join("")).not.toContain("ring_sweep_failed");
    });
  });
});
