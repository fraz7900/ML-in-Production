// T-041 S6b2 (design sections 3, 9 "Locks", 10 and 12: tests 1, 3 and 13 as far as they are about these ends): a block and a
// closed account end open requests. Orders are forced with locks and seen in pg_locks. A role whose name starts with `slow`
// waits, while it writes the end of a request and so holds its row, for the key that the test holds (a trigger).
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { againOn503, callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { sweepTalkRequests } from "./end.js";

type Ender = "block" | "closing";
const ENDERS: Ender[] = ["block", "closing"];

describe.skipIf(skipDbTests)("a block and a closed account end open requests (requires compose)", { timeout: 120_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; id: string; status: string }>;
  // PostgreSQL's own refusal, on any connection of a role.
  let deadlocks = 0;
  let watched: Set<string>;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await run(`CREATE FUNCTION test_park_end() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN PERFORM pg_advisory_xact_lock(777); END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER test_park_end BEFORE UPDATE ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park_end()");
  }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  let scenarios = 0;
  beforeEach(() => {
    s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` });
    events = [];
    watched = new Set();
    // Every account here registers twice for a closing: more than the limit of a minute allows.
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "talk.request.updated") {
        events.push(...accounts.map((to) => ({ to, id: body.request.id, status: body.request.status })));
      }
      return send.call(this, accounts, body, ...rest);
    });
  });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  // A role whose connections are watched for a deadlock from their first statement on.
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
  // A stored request of one minute, `age` old.
  async function stored(from: User, to: User, over: { held?: boolean; age?: string; id?: string } = {}) {
    const { held = false, age = "1 second", id = newOpaqueId("treq") } = over;
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, idempotency_key,
      created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5,
      now() - $6::interval, now() - $6::interval + interval '1 minute')`,
    id, from.accountId, to.accountId, held, randomUUID(), age);
    return id;
  }
  const statusOf = async (...ids: string[]) => Promise.all(ids.map(async (id) =>
    (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0]!.status as string));
  const told = (id: string) => events.filter((event) => event.id === id).map((event) => event.to).sort();
  const ids = (...users: User[]) => users.map((user) => user.accountId).sort();
  const act = (who: User, id: string, action: string, as: Role = role("act")) =>
    s.send(as, "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });
  const get = (url: string, who: User) => s.send(role("read"), "GET", url, who);
  const ask = (as: Role, from: User, to: User) => s.send(as, "POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const sweep = (as: Role = role("sweep")) =>
    sweepTalkRequests({ pool: as.pool, delivery: new Delivery(undefined) } as unknown as Services);
  const block = (by: User, other: User, as: Role = role("block")) =>
    s.send(as, "POST", "/v1/blocks", by, { accountId: other.accountId });
  // The phone of `who` registers again, so that their account is closed.
  async function closing(who: User, as: Role = role("closing")) {
    const register = await callPeople(as.app, suite.pool).closing(who);
    return () => againOn503(register);
  }
  // `by` ends what lies between `gone` and `other`: `other` blocks them, or their account is closed.
  async function end(by: Ender, gone: User, other: User, as: Role = role(by)) {
    const started = by === "block" ? () => block(other, gone, as) : await closing(gone, as);
    return { start: async () => (await started()).statusCode, done: by === "block" ? 204 : 201 };
  }
  const holdRow = (id: string) =>
    s.hold(role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]]]);
  const holdKey = () => s.hold(role("holder"), ["SELECT pg_advisory_xact_lock(777)"]);
  const waitingFor = async (as: Role) => (await run(`SELECT l.locktype FROM pg_locks l JOIN pg_stat_activity a USING (pid)
    WHERE NOT l.granted AND a.application_name = $1
      AND NOT (l.locktype = 'advisory' AND l.classid = 0 AND l.objid = 0)`, as.appName)).rows.map((row) => row.locktype as string);
  // Parked: it waits for something of this test. A closing also queues for the key (0, 0), which other suites hold.
  async function park<T>(as: Role, request: () => Promise<T>) {
    const handle = s.start(request);
    await s.until(`${as.name} waits`, async () => {
      if (handle.done) throw new Error(`${as.name} finished before it waited`);
      return (await waitingFor(as)).length > 0;
    }, 10_000);
    return handle;
  }
  const bare = (reply: { statusCode: number; body: string; headers: object }) => {
    const headers = Object.entries(reply.headers).filter(([name]) => name !== "date" && name !== "content-length");
    return JSON.stringify([reply.statusCode, headers,
      reply.body.replace(/(treq|acct)_[\w-]+/g, "$1").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time")]);
  };

  it("a block ends the open requests of the two, both ways, and nothing else", async () => {
    const [a, b, c, d] = await people(4);
    const rows = [await stored(a!, b!), await stored(b!, a!, { held: true }), await stored(c!, a!), await stored(d!, b!)];
    expect((await block(b!, a!)).statusCode).toBe(204);
    expect(await statusOf(...rows)).toEqual(["withdrawn_block", "withdrawn_block", "pending", "pending"]);
    // Both are told, but the person asked by the held one is not.
    await expect.poll(() => rows.map(told)).toEqual([ids(a!, b!), ids(b!), [], []]);
  });

  it("a closing ends the account's open requests and tells the others only, never of a held one to the person asked", async () => {
    const [gone, b, c, d, e] = await people(5);
    const sent = await stored(gone!, b!);
    const received = [await stored(c!, gone!), await stored(d!, gone!, { held: true })];
    const other = await stored(e!, b!);
    const run1 = await closing(gone!);
    const made = await run1();
    expect(made.statusCode).toBe(201);
    expect(await statusOf(sent, ...received, other)).toEqual(
      ["withdrawn_closed", "withdrawn_closed", "withdrawn_closed", "pending"]);
    await expect.poll(() => [sent, ...received, other].map(told)).toEqual([ids(b!), ids(c!), ids(d!), []]);
    const fresh = made.json<{ sessionToken: string; accountId: string }>();
    expect((await get("/v1/talk-requests", fresh as User)).json()).toEqual({ items: [] });

    const [asker, asked] = await people(2);
    const held = await stored(asker!, asked!, { held: true });
    expect((await (await closing(asker!))()).statusCode).toBe(201);
    expect([await statusOf(held), told(held)]).toEqual([["withdrawn_closed"], []]);
  });

  it.each(ENDERS)("stores `expired` at a %s for a request whose time is over", async (by) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "2 minutes" });
    const ender = await end(by, b!, a!);
    expect(await ender.start()).toBe(ender.done);
    expect(await statusOf(id)).toEqual(["expired"]);
    await expect.poll(() => told(id)).toEqual(by === "block" ? ids(a!, b!) : ids(a!));
  });

  it("lets the asker read a block, a closing and `not now` alike, except for the time", async () => {
    const read = async (ending: (a: User, b: User, id: string) => Promise<unknown>) => {
      const [a, b] = await people(2);
      const id = await stored(a!, b!);
      await ending(a!, b!, id);
      await expect.poll(() => told(id).includes(a!.accountId)).toBe(true);
      const replies = [await get(`/v1/talk-requests/${id}`, a!), await get("/v1/talk-requests", a!),
        await get("/v1/me/practice", a!), await act(a!, id, "cancel")];
      return [...replies.map(bare), ...events.filter((e) => e.id === id && e.to === a!.accountId).map((e) => e.status)];
    };
    const notNow = await read((_, b, id) => act(b, id, "decline"));
    expect(await read((a, b) => block(b, a))).toEqual(notNow);
    expect(await read(async (_, b) => (await closing(b))())).toEqual(notNow);
    expect(notNow.at(-1)).toBe("closed");
  });

  // Test 3: the person asked learns nothing of a held request. They ask the asker in the meantime.
  type Ending = (a: User, b: User) => PromiseLike<{ statusCode: number }>;
  it.each<[string, Ending]>([
    ["a block by the asker", (a: User, b: User) => block(a, b)],
    ["a block by the person asked", (a: User, b: User) => block(b, a)],
    ["the closing of the asker", async (a: User) => (await closing(a))()],
  ])("never shows or tells the person asked a held request that ends by %s", async (_, ending) => {
    const [a, b] = await people(2);
    const held = await stored(a!, b!, { held: true });
    await stored(b!, a!);
    expect((await ending(a!, b!)).statusCode).toBeLessThan(300);
    const replies = async (id: string) =>
      [await get(`/v1/talk-requests/${id}`, b!), await act(b!, id, "decline"), await act(b!, id, "cancel")].map(bare);
    expect(await replies(held)).toEqual(await replies(newOpaqueId("treq")));
    expect((await get("/v1/talk-requests", b!)).body).not.toContain(held);
    expect(told(held)).not.toContain(b!.accountId);
  });

  // The order of the rows, and the wait. The second row is stored first, so that a scan without an order meets it first.
  it.each(ENDERS)("a %s waits for a held row, takes the rows by id and reaches the call after them", async (by) => {
    const [a, b] = await people(2);
    const { callId } = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId);
    const rest = newOpaqueId("treq").slice(6);
    const second = await stored(b!, a!, { held: true, id: `treq_b${rest}` });
    const first = await stored(a!, b!, { id: `treq_a${rest}` });
    const holder = await holdRow(first);
    const as = role(by);
    const ender = await end(by, b!, a!, as);
    const ending = await park(as, ender.start);
    expect(await waitingFor(as)).toEqual(["transactionid"]);
    // It holds no later row while it waits for an earlier one, nor the call, which comes after every request.
    await expect(run("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE NOWAIT", second)).resolves.toBeDefined();
    await expect(run("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE NOWAIT", callId)).resolves.toBeDefined();
    await holder.release();
    expect(await ending.promise).toBe(ender.done);
    expect(await statusOf(first, second)).toEqual(Array(2).fill(by === "block" ? "withdrawn_block" : "withdrawn_closed"));
  });

  const WRITERS = [["cancel", "cancelled", "advisory"], ["decline", "declined", "advisory"],
    ["sweep", "expired", "transactionid"]] as const;
  const BESIDE = ENDERS.flatMap((by) => WRITERS.map(([writer, status, waits]) => [by, writer, status, waits] as const));
  const write = (writer: string, a: User, b: User, id: string, as: Role) =>
    writer === "sweep" ? sweep(as) : act(writer === "cancel" ? a : b, id, writer, as).then(() => undefined);

  it.each(BESIDE)("a %s behind a %s leaves its end and tells nothing more", async (by, writer, status, waits) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, writer === "sweep" ? { age: "2 minutes" } : {});
    const key = await holdKey();
    const slow = role("slow_writer");
    const writing = await park(slow, () => write(writer, a!, b!, id, slow));
    const as = role(by);
    const ender = await end(by, b!, a!, as);
    const ending = await park(as, ender.start);
    expect(await waitingFor(as)).toEqual([waits]);
    await key.release();
    await writing.promise;
    expect(await ending.promise).toBe(ender.done);
    expect(await statusOf(id)).toEqual([status]);
    await expect.poll(() => told(id)).toEqual(ids(a!, b!));
  });

  it.each(BESIDE)("a %s before a %s ends the request, which the other then finds ended", async (by, writer) => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "5 seconds" });
    const key = await holdKey();
    const slow = role("slow_ender");
    const ender = await end(by, b!, a!, slow);
    const ending = await park(slow, ender.start);
    const as = role("writer");
    if (writer === "sweep") {
      // The sweep waits for nobody.
      await sweep(as);
      expect(ending.done).toBe(false);
      await key.release();
    } else {
      const writing = await park(as, async () => (await act(writer === "cancel" ? a! : b!, id, writer, as)).statusCode);
      await key.release();
      // A closed account's own action finds no sign-in any more.
      expect(await writing.promise).toBe(by === "closing" && writer === "decline" ? 401 : 409);
    }
    expect(await ending.promise).toBe(ender.done);
    expect(await statusOf(id)).toEqual([by === "block" ? "withdrawn_block" : "withdrawn_closed"]);
    await expect.poll(() => told(id)).toEqual(by === "block" ? ids(a!, b!) : ids(a!));
  });

  // The create waits for the very row that the block or the closing wants: the asker's old request to C.
  it.each(ENDERS.flatMap((by) => [[by, "create"], [by, "ender"]] as const))(
    "a %s of C and a create to B wait for one row, the %s first", async (by, leads) => {
      const [a, b, c] = await people(3);
      const old = await stored(a!, c!, { age: "2 minutes" });
      const holder = await holdRow(old);
      const [asks, ends] = [role("ask"), role(by)];
      const ender = await end(by, c!, a!, ends);
      const create = () => park(asks, async () => (await ask(asks, a!, b!)).statusCode);
      const ending = () => park(ends, ender.start);
      const [first, second] = leads === "create" ? [await create(), await ending()] : [await ending(), await create()];
      // The first waits for the holder's transaction, the second behind it for the row itself.
      expect([await waitingFor(leads === "create" ? asks : ends), await waitingFor(leads === "create" ? ends : asks)])
        .toEqual([["transactionid"], ["tuple"]]);
      await holder.release();
      expect([await first.promise, await second.promise].sort()).toEqual([201, ender.done].sort());
      expect(await statusOf(old)).toEqual(["expired"]);
      expect(deadlocks).toBe(0);
    });

  it.each(ENDERS)("a %s behind a create of the same two ends the new request too", async (by) => {
    const [a, b] = await people(2);
    const old = await stored(a!, b!, { age: "2 minutes" });
    const holder = await holdRow(old);
    const [asks, ends] = [role("ask"), role(by)];
    const ender = await end(by, b!, a!, ends);
    const creating = await park(asks, () => ask(asks, a!, b!));
    const ending = await park(ends, ender.start);
    expect(await waitingFor(ends)).toEqual(["advisory"]);
    await holder.release();
    const made = await creating.promise;
    expect([made.statusCode, await ending.promise]).toEqual([201, ender.done]);
    expect(await statusOf(made.json().id)).toEqual([by === "block" ? "withdrawn_block" : "withdrawn_closed"]);
  });

  // Test 13, with calls put in by hand.
  async function inCallWithRequests(a: User, b: User, heldAge = "1 second") {
    const { callId } = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    return { callId, open: [await stored(a, b), await stored(b, a, { held: true, age: heldAge })] };
  }

  it.each(ENDERS)("a %s ends the call and the requests in one transaction", async (by) => {
    const [a, b] = await people(2);
    const { callId, open } = await inCallWithRequests(a!, b!);
    const ender = await end(by, b!, a!);
    expect(await ender.start()).toBe(ender.done);
    expect((await run("SELECT state FROM calls WHERE id = $1", callId)).rows).toEqual([{ state: "ended" }]);
    const written = await run(`SELECT xmin::text AS x FROM calls WHERE id = $1
      UNION ALL SELECT xmin::text FROM talk_requests WHERE id = ANY($2)`, callId, open);
    expect([written.rowCount, new Set(written.rows.map((row) => row.x)).size]).toEqual([3, 1]);
  });

  it("counts a deadlock made on purpose", async () => {
    deadlocks = 0;
    const [one, two] = [await role("one").pool.connect(), await role("two").pool.connect()];
    const lock = (client: typeof one, key: number) => client.query("SELECT pg_advisory_xact_lock(-41062, $1)", [key]);
    try {
      for (const client of [one, two]) await client.query("BEGIN");
      await lock(one, 1);
      await lock(two, 2);
      expect((await Promise.allSettled([lock(one, 2), lock(two, 1)])).map((result) => result.status).sort())
        .toEqual(["fulfilled", "rejected"]);
      expect(deadlocks).toBe(1);
    } finally {
      for (const client of [one, two]) { await client.query("ROLLBACK"); client.release(); }
      deadlocks = 0;
    }
  });

  it.each(ENDERS)("makes no circle and leaves nothing open in 20 mixed rounds with a %s", async (by) => {
    deadlocks = 0;
    for (let round = 0; round < 20; round++) {
      const [a, b, c, d] = await people(4);
      // B's held request has run out: B's create and the ender both want its row. C asks A.
      const { callId, open } = await inCallWithRequests(a!, b!, "2 minutes");
      const other = await stored(c!, a!);
      const ender = await end(by, b!, a!);
      const late = () => new Promise((done) => setTimeout(done, round % 5));
      const status = async (reply: PromiseLike<{ statusCode: number }>) => (await reply).statusCode;
      const [ended, cancelled, declined, hungUp, asked] = await Promise.all([
        (async () => { if (round % 2) await late(); return ender.start(); })(),
        status(act(a!, open[0]!, "cancel")),
        status(act(a!, other, "decline")),
        status(s.send(role("end"), "POST", `/v1/calls/${callId}/actions`, a!, { callId, action: "end" })),
        status(ask(role("ask"), b!, d!)),
        sweep(),
      ]);
      expect(ended).toBe(ender.done);
      expect([200, 409]).toContain(cancelled);
      expect([200, 409]).toContain(declined);
      expect([200, 503]).toContain(hungUp);
      expect([201, 401, 409, 503]).toContain(asked);
      expect((await run(`SELECT 1 FROM talk_requests WHERE status = 'pending' AND (id = ANY($1)
        OR ($2 AND $3 IN (requester, recipient)))`, open, by === "closing", b!.accountId)).rowCount).toBe(0);
    }
    expect(deadlocks).toBe(0);
  });

  it("gives a request to nobody without a saved profile, so `used` needs no word for requests", async () => {
    const [a, b, unsaved] = await people(3);
    await run("UPDATE accounts SET profile_set = false WHERE id = $1", unsaved!.accountId);
    // Without one, an asker has no language to offer, and a person asked shows none.
    expect((await ask(role("ask"), unsaved!, b!)).statusCode).toBe(400);
    expect((await ask(role("ask"), a!, unsaved!)).statusCode).toBe(409);
    expect((await ask(role("ask"), a!, b!)).statusCode).toBe(201);
    expect((await run(`SELECT count(*)::int AS requests, count(*) FILTER (WHERE NOT a.profile_set)::int AS unsaved
      FROM talk_requests r JOIN accounts a ON a.id IN (r.requester, r.recipient)
      WHERE $1 IN (r.requester, r.recipient)`, a!.accountId)).rows[0]).toEqual({ requests: 2, unsaved: 0 });
  });
});
