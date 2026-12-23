// T-041 S5a, design test 10: a block beside each other writer of a call, 20 rounds each: one end, one event for each person,
// no deadlock. The loop and the closing of an account join with S5c1.
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { expireRingingCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { retryRoomCleanup } from "./rooms/media.js";
import type { Services } from "./services.js";
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ROUNDS = 20;
const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];

describe.skipIf(skipDbTests)("T-041 S5a a block beside the other writers (requires compose)", { timeout: 180_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  // PostgreSQL's own refusal, whoever ran the statement: a request, a sweep or a clean-up.
  let deadlocks = 0;
  const events = vi.spyOn(Delivery.prototype, "event");
  // Two hundred accounts in a minute is more than the registration limit allows.
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = createAppPool(suite.config.DATABASE_URL);
    pool.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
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

  // `other` runs beside the caller's block; `replies` are the statuses it may have.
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
      other: async () => { await retryRoomCleanup(services); return 0; } },
    { name: "a third person's call", replies: [201, 409],
      setup: async () => {
        const call = await people.friendCall("accepted");
        const by = await people.person();
        return { ...call, third: { by, friendshipId: await people.enabled(by, call.callee) } };
      },
      other: ({ third }) => status(people.send("POST", "/v1/calls", third!.by, { friendshipId: third!.friendshipId })) },
  ];

  it.each(writers)("a block beside $name: one end, one event for each person, no deadlock", async ({ setup, replies, other }) => {
    const made: TestCall[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const call = await setup();
      made.push(call);
      const [blocked, reply] = await Promise.all([status(people.block(call.caller, call.callee)), other(call)]);
      // 503 (also for a hang-up): the act is stored and another request or pass is still closing the room.
      expect([204, 503]).toContain(blocked);
      expect(replies).toContain(reply);
    }
    const ends = () => made.map((call) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id
      && ENDS.includes(body.type)).flatMap(([accounts]) => accounts).sort());
    const once = made.map((call) => [call.caller.accountId, call.callee.accountId].sort());
    await expect.poll(ends, { timeout: 5_000 }).toEqual(once);
    expect((await pool.query("SELECT 1 FROM calls WHERE id = ANY($1) AND state IN ('ringing','accepted')",
      [made.map((call) => call.id)])).rowCount).toBe(0);
    expect(deadlocks).toBe(0);
  });
});
