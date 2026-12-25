// T-041 S5a, S5c1 and S5c3, design test 10: a block, then the loop of S5c1, then the closing of an account, each beside
// every other writer of a call, 20 rounds each: one end, one event for each person, no deadlock.
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { mustEndPasses } from "./calls/must-end.js";
import { expireRingingCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { retryRoomCleanup } from "./rooms/media.js";
import { createOccupancy } from "./rooms/occupancy.js";
import type { Services } from "./services.js";
import { againOn503, callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ROUNDS = 20;
const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];

describe.skipIf(skipDbTests)("T-041 S5 a block and the loop beside the other writers (requires compose)", { timeout: 180_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  // PostgreSQL's own refusal, whoever ran the statement: a request, a sweep or a clean-up.
  let deadlocks = 0;
  // While `patient`, the loop waits 10 s for a lock: its own 250 ms would end the wait while a forced order is still being
  // set up. A held row has its test in calls-must-end.
  let patient = false;
  let lengthened = 0;
  const events = vi.spyOn(Delivery.prototype, "event");
  // Two hundred accounts in a minute is more than the registration limit allows.
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = createAppPool(suite.config.DATABASE_URL);
    pool.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
      const query = client.query.bind(client) as (...args: unknown[]) => unknown;
      client.query = ((request: { text?: string }, ...rest: unknown[]) => {
        if (!patient || request.text !== "SET LOCAL lock_timeout = 250") return query(request, ...rest);
        lengthened++;
        return query({ ...request, text: "SET LOCAL lock_timeout = 10000" }, ...rest);
      }) as typeof client.query;
    });
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, pool);
    services = { pool, config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app?.close(); await pool?.end(); await suite?.close(); }, 20_000);

  it("counts a deadlock made on purpose", async () => {
    const [one, two] = [await pool.connect(), await pool.connect()];
    const lock = (client: typeof one, key: number) => client.query("SELECT pg_advisory_xact_lock(-41051, $1)", [key]);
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

  // A practice call whose room is due to be closed. Older clean-ups go first, so that a pass takes this one.
  const cleanupDue = async () => {
    const call = await people.practiceCall();
    await pool.query("DELETE FROM room_cleanup");
    await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]);
    return call;
  };
  // `other` runs beside the caller's block, or beside the loop; `replies` are the statuses it may have.
  type Racing = TestCall & { third?: { by: Person; friendshipId: string } };
  type Writer = { name: string; setup: () => Promise<Racing>; replies: number[]; other: (call: Racing) => Promise<number> };
  const status = async (reply: PromiseLike<{ statusCode: number }>) => (await reply).statusCode;
  const writers: Writer[] = [
    { name: "a hang-up", setup: () => people.practiceCall(), replies: [200, 503],
      other: (call) => status(people.action(call.callee, call.id, "end")) },
    { name: "an accept", setup: () => people.friendCall("ringing"), replies: [200, 409],
      other: (call) => status(people.action(call.callee, call.id, "accept")) },
    { name: "the ring sweep", setup: async () => { const call = await people.friendCall("ringing"); await people.ringOut(pool, call.id); return call; },
      replies: [0], other: async () => { await expireRingingCalls(services); return 0; } },
    { name: "the clean-up pass", replies: [0],
      setup: cleanupDue,
      // A close that takes a moment, so that the row is held when some blocks come to read it.
      other: async () => {
        const close = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
        await retryRoomCleanup({ ...services, media: { ...idleMedia, close } });
        return 0;
      } },
    { name: "a third person's call", replies: [201, 409],
      setup: async () => {
        const call = await people.friendCall("accepted");
        const by = await people.person();
        return { ...call, third: { by, friendshipId: await people.enabled(by, call.callee) } };
      },
      other: ({ third }) => status(people.send("POST", "/v1/calls", third!.by, { friendshipId: third!.friendshipId })) },
  ];

  // `first` runs beside the writer, and `after` once both are done.
  async function rounds({ setup, replies, other }: Writer, first: (call: Racing, round: number) => Promise<unknown>,
    after: () => Promise<unknown> = async () => undefined) {
    const made: TestCall[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const call = await setup();
      made.push(call);
      const [, reply] = await Promise.all([first(call, round), other(call)]);
      expect(replies).toContain(reply);
      await after();
    }
    await endedOnce(made);
  }

  // Each call is over, each of its two people heard it once, and there was no deadlock.
  async function endedOnce(made: TestCall[]) {
    const ends = () => made.map((call) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id
      && ENDS.includes(body.type)).flatMap(([accounts]) => accounts).sort());
    const once = made.map((call) => [call.caller.accountId, call.callee.accountId].sort());
    await expect.poll(ends, { timeout: 5_000 }).toEqual(once);
    expect((await pool.query("SELECT 1 FROM calls WHERE id = ANY($1) AND state IN ('ringing','accepted')",
      [made.map((call) => call.id)])).rowCount).toBe(0);
    expect(deadlocks).toBe(0);
  }

  // A hang-up may answer 503: it is stored and another request or pass is still closing the room. A block answers 204 (D-472).
  // In every second round the other writer gets a few milliseconds' start. A row it holds is skipped (S5c2), and the loop
  // then ends that call: one pass of it after each round.
  const pass = () => mustEndPasses(services, new AbortController().signal)();
  it.each(writers)("a block beside $name: one end, one event for each person, no deadlock", async (writer) => {
    await rounds(writer, async (call, round) => {
      if (round % 2) await new Promise((resolve) => setTimeout(resolve, round));
      expect(await status(people.block(call.caller, call.callee))).toBe(204);
    }, pass);
  });

  // The 30-second loop with LiveKit's answer "nobody there", looked at until one more look ends the call.
  const emptyRooms = { ...idleMedia, participants: async () => [], rooms: async (names: string[]) => (await pool.query<{ name: string; sid: string }>(
    "SELECT id AS name, room_sid AS sid FROM calls WHERE id = ANY($1)", [names])).rows.map((room) => ({ ...room, metadata: "n" })) };
  let occupancy = createOccupancy();
  const look = (seconds: number) => occupancy.pass({ ...services, media: emptyRooms, occupancy }, () => seconds * 1000);
  const besideLoop: Writer[] = [...writers,
    { name: "a block", setup: () => people.practiceCall(), replies: [204],
      other: (call) => status(people.block(call.callee, call.caller)) },
    { name: "the 30-second loop", replies: [0],
      setup: async () => {
        const call = await people.practiceCall();
        occupancy = createOccupancy();
        for (const seconds of [0, 9, 18, 27]) await look(seconds);
        return call;
      },
      other: async () => { await look(31); return 0; } },
  ];

  // So that both sides get to be first: in every second round the cause stands before the two start, and in the others it
  // is written only after the other writer had a few milliseconds. A row the other one holds comes again next pass.
  it.each(besideLoop)("the loop beside $name: one end, one event for each person, no deadlock", async (writer) => {
    const suspend = (call: Racing) => pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.caller.accountId]);
    let made = 0;
    const setup = async () => {
      const call = await writer.setup();
      if (made++ % 2 === 0) await suspend(call);
      return call;
    };
    await rounds({ ...writer, setup }, async (call, round) => {
      if (round % 2) {
        await new Promise((resolve) => setTimeout(resolve, round));
        await suspend(call);
      }
      await pass();
    }, pass);
  });

  // S5c3: the closing of the caller's account beside each writer. In a third of the rounds the writer starts first, in a
  // third the closing, and in a third both at once. A row the writer holds is left to the loop.
  let close: () => Promise<number> = async () => 0;
  const besideClosing: Writer[] = [...besideLoop,
    { name: "a second registration of the same phone", setup: () => people.practiceCall(), replies: [201], other: () => close() },
    // The call already may not go on, so the loop and the closing both want to end it.
    { name: "the must-end loop", replies: [0],
      setup: async () => {
        const call = await people.practiceCall();
        await pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId]);
        return call;
      },
      other: async () => { await pass(); return 0; } },
  ];
  it.each(besideClosing)("the closing beside $name: one end, one event for each person, no deadlock", async (writer) => {
    const replies = new Set<number>();
    let at = 0;
    const lead = (turn: number) => at % 3 === turn ? new Promise((resolve) => setTimeout(resolve, 60)) : undefined;
    const setup = async () => {
      const call = await writer.setup();
      const run = await people.closing(call.caller);
      close = () => status(againOn503(run));
      return call;
    };
    const other = async (call: Racing) => {
      await lead(2);
      const reply = await writer.other(call);
      replies.add(reply);
      return reply;
    };
    await rounds({ ...writer, setup, other }, async (_call, round) => {
      at = round;
      await lead(1);
      expect(await close()).toBe(201);
    }, pass);
    // Both orders really happened: an accept is stored before the closing, or refused after it.
    if (writer.name === "an accept") expect([...replies].sort()).toEqual([200, 409]);
  });

  // The closing beside the clean-up pass, each order forced (F-T-041-1422): the rounds above rarely make the two meet.
  const stored = async (id: string) => (await pool.query(
    "SELECT state, (SELECT count(*)::int FROM room_cleanup WHERE call_id = id) AS rooms FROM calls WHERE id = $1", [id]))
    .rows[0] as unknown;
  const toldOnce = (call: TestCall) => expect.poll(() => events.mock.calls
    .filter(([, body]) => "callId" in body && body.callId === call.id && ENDS.includes(body.type))
    .flatMap(([accounts]) => accounts).sort()).toEqual([call.caller.accountId, call.callee.accountId].sort());
  const gate = () => {
    let open: () => void = () => undefined;
    const passed = new Promise<void>((resolve) => { open = resolve; });
    return { open: () => open(), passed };
  };

  it("the closing beside a clean-up that holds the row: it skips the call, and the loop ends it once", async () => {
    const call = await cleanupDue();
    const run = await people.closing(call.caller);
    const [asked, answer] = [gate(), gate()];
    const cleaning = retryRoomCleanup({ ...services,
      media: { ...idleMedia, close: async () => { asked.open(); await answer.passed; } } });
    try {
      await asked.passed; // the clean-up is at LiveKit, with the call's row
      expect((await againOn503(run)).statusCode).toBe(201);
      expect(await stored(call.id)).toEqual({ state: "accepted", rooms: 1 });
    } finally {
      answer.open();
      await cleaning;
    }
    await pass();
    expect(await stored(call.id)).toEqual({ state: "ended", rooms: 1 });
    await toldOnce(call);
  });

  it("a clean-up beside the closing that holds the row: it waits, then closes the room of the ended call", async () => {
    const call = await cleanupDue();
    const run = await people.closing(call.caller);
    const holder = await pool.connect();
    const behind = async (pid: number) => (await pool.query<{ pid: number }>(
      "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows[0]?.pid;
    let closing: ReturnType<typeof run> | undefined;
    let cleaning: Promise<void> | undefined;
    try {
      await holder.query("BEGIN");
      // The closing stops at the room record, with the call ended and not committed.
      await holder.query("SELECT 1 FROM room_cleanup WHERE call_id = $1 FOR UPDATE", [call.id]);
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      closing = againOn503(run);
      let closer: number | undefined;
      await expect.poll(async () => (closer = await behind(pid)), { timeout: 10_000, interval: 10 }).toBeDefined();
      cleaning = retryRoomCleanup(services);
      await expect.poll(() => behind(closer!), { timeout: 4_000, interval: 10 }).toBeDefined();
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect((await closing).statusCode).toBe(201);
    await cleaning;
    expect(await stored(call.id)).toEqual({ state: "ended", rooms: 0 });
    await toldOnce(call);
  });

  // Until `count` sessions wait for `pid`, directly or behind one another.
  const queued = (pid: number, count: number) => expect.poll(async () => (await pool.query<{ n: number }>(`WITH RECURSIVE queue(pid)
    AS (VALUES ($1::int) UNION SELECT a.pid FROM pg_stat_activity a, queue q WHERE q.pid = ANY(pg_blocking_pids(a.pid)))
    SELECT count(*)::int - 1 AS n FROM queue`, [pid])).rows[0]!.n, { interval: 5, timeout: 5_000 }).toBe(count);

  // Both orders, forced: the test holds the call row, and the two queue for it one after the other. A block that comes
  // first does not queue.
  it.each([
    ["a hang-up that queues before the loop: the call ends as hangup", "a hang-up", "before", "hangup"],
    ["a hang-up that queues after the loop: the call ends as staff", "a hang-up", "after", "staff"],
    ["a block that comes before the loop skips the held row and is stored at once; the loop ends the call",
      "a block", "before", "blocked"],
    ["a block that queues after the loop: the call ends as staff", "a block", "after", "staff"],
  ] as const)("%s", async (_title, name, place, endKind) => {
    const { replies, other } = besideLoop.find((writer) => writer.name === name)!;
    const call = await people.practiceCall();
    await pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.caller.accountId]);
    const loop = () => mustEndPasses(services, new AbortController().signal)();
    const act = () => other(call).then((reply) => expect(replies).toContain(reply));
    const holder = await pool.connect();
    const started: Promise<unknown>[] = [];
    lengthened = 0;
    patient = true;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      let waiting = 0;
      for (const start of place === "before" ? [act, loop] : [loop, act]) {
        const run = start();
        started.push(run);
        // A block that comes first skips the held row (S5c2): it is stored at once and leaves the call to the loop.
        if (name === "a block" && place === "before" && start === act) await run;
        else await queued(pid, ++waiting);
      }
      await holder.query("COMMIT");
      await Promise.all(started);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await Promise.allSettled(started);
      patient = false;
    }
    expect(lengthened).toBeGreaterThan(0);
    expect((await pool.query("SELECT end_kind FROM calls WHERE id = $1", [call.id])).rows[0]).toEqual({ end_kind: endKind });
    await endedOnce([call]);
  });
});
