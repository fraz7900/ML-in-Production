// T-041 S5a and S5c1, design test 10: a block, and then the loop of S5c1, beside each other writer of a call, 20 rounds each:
// one end, one event for each person, no deadlock. The closing of an account joins with S5c3.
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
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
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
      setup: async () => {
        const call = await people.practiceCall();
        await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]);
        return call;
      },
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

  // 503 (also for a hang-up): the act is stored and another request or pass is still closing the room.
  // In every second round the other writer gets a few milliseconds' start. A row it holds is skipped (S5c2), and the loop
  // then ends that call: one pass of it after each round.
  const pass = () => mustEndPasses(services, new AbortController().signal)();
  it.each(writers)("a block beside $name: one end, one event for each person, no deadlock", async (writer) => {
    await rounds(writer, async (call, round) => {
      if (round % 2) await new Promise((resolve) => setTimeout(resolve, round));
      expect([204, 503]).toContain(await status(people.block(call.caller, call.callee)));
    }, pass);
  });

  // The 30-second loop with LiveKit's answer "nobody there", looked at until one more look ends the call.
  const emptyRooms = { ...idleMedia, participants: async () => [], rooms: async (names: string[]) => (await pool.query<{ name: string; sid: string }>(
    "SELECT id AS name, room_sid AS sid FROM calls WHERE id = ANY($1)", [names])).rows.map((room) => ({ ...room, metadata: "n" })) };
  let occupancy = createOccupancy();
  const look = (seconds: number) => occupancy.pass({ ...services, media: emptyRooms, occupancy }, () => seconds * 1000);
  const besideLoop: Writer[] = [...writers,
    { name: "a block", setup: () => people.practiceCall(), replies: [204, 503],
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
