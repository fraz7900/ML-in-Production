// T-041 S5c3 (design t041-s5-design.md section 6): the closing of an account (T-048) ends its one live call. Nothing
// reaches the closed account, by socket or by push: its phone now has the new account. A call row that another writer holds
// is left to the loop, and a closing that rolls back leaves the call as it was.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool, startServer } from "./app.js";
import { mustEndPasses } from "./calls/must-end.js";
import { expireRingingCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { againOn503, callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

interface Frame { type: string; callId?: string; reason?: string }
const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

describe.skipIf(skipDbTests)("T-041 S5c3 the closing of an account ends its call (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let port: number;
  // The sweep and the loop as their own callers, with a delivery of their own.
  let services: Services;
  const sockets: WebSocket[] = [];
  const pushes: Array<{ account: string; kind: string }> = [];
  const push = async (account: string, payload: { kind: string }) => { pushes.push({ account, kind: payload.kind }); };
  const events = vi.spyOn(Delivery.prototype, "event");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    const fake = { standard: push, voip: push as never };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, push: fake });
    port = await startServer(app, 0);
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config, delivery: new Delivery(fake), media: idleMedia,
      warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterEach(() => { for (const socket of sockets.splice(0)) socket.close(); });
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app?.close(); await suite?.close(); }, 20_000);

  async function listen(who: Person) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who.sessionToken]);
    const frames: Frame[] = [];
    socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data)) as Frame));
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    sockets.push(socket);
    const calls = () => frames.filter((frame) => frame.type.startsWith("call."))
      .map(({ type, reason }) => (reason ? `${type} ${reason}` : type));
    return { socket, frames, calls };
  }
  // A call whose setting up has sent all it sends: the ring's push holds the row for a moment.
  async function made(kind: "ringing" | "accepted" | "practice"): Promise<TestCall> {
    const call = kind === "practice" ? await people.practiceCall() : await people.friendCall(kind);
    if (kind === "ringing") await expect.poll(() => pushes.some((sent) => sent.account === call.callee.accountId)).toBe(true);
    await settle();
    pushes.length = 0;
    events.mockClear();
    return call;
  }
  const stored = async (id: string) => (await suite.pool.query<{ state: string; end_kind: string | null; rooms: number }>(
    `SELECT state, end_kind, (SELECT count(*)::int FROM room_cleanup WHERE call_id = id) AS rooms FROM calls WHERE id = $1`,
    [id])).rows[0]!;
  const told = (id: string) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === id)
    .flatMap(([accounts]) => accounts).sort();
  // A slow 503 is asked again: see againOn503.
  const close = async (who: Person, handle?: string) => (await againOn503(await people.closing(who, handle))).statusCode;

  // Both sockets are open when the closing commits.
  async function closes(call: TestCall, side: "caller" | "callee") {
    const closed = await listen(call[side]);
    const other = await listen(call[side === "caller" ? "callee" : "caller"]);
    expect(closed.socket.readyState).toBe(WebSocket.OPEN);
    expect(await close(call[side])).toBe(201);
    return { closed, other };
  }

  it.each([
    ["a ringing friend call, by the caller", "ringing", "caller", "call.cancelled", "cancelled"],
    ["a ringing friend call, by the callee", "ringing", "callee", "call.declined", "declined"],
    ["an accepted friend call, by the caller", "accepted", "caller", "call.ended hangup", "ended"],
    ["an accepted friend call, by the callee", "accepted", "callee", "call.ended hangup", "ended"],
    ["a practice call, by the caller", "practice", "caller", "call.ended hangup", "ended"],
    ["a practice call, by the callee", "practice", "callee", "call.ended hangup", "ended"],
  ] as const)("ends %s as that person's own act, told to the other person only", async (_name, kind, side, event, state) => {
    const call = await made(kind);
    const { closed, other } = await closes(call, side);
    expect(await stored(call.id)).toEqual({ state, end_kind: kind === "practice" ? "hangup" : null, rooms: 1 });
    await expect.poll(other.calls).toEqual([event]);
    await settle();
    expect(other.calls()).toEqual([event]);
    expect(closed.frames).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it("expires a ring that ran out, and pushes no missed call to a closed callee", async () => {
    const call = await made("ringing");
    await people.ringOut(suite.pool, call.id);
    const { closed, other } = await closes(call, "callee");
    expect((await stored(call.id)).state).toBe("expired");
    await expect.poll(other.calls).toEqual(["call.expired"]);
    await settle();
    expect(closed.frames).toEqual([]);
    expect(pushes).toEqual([]);
  });

  it("pushes one missed call to the callee of a closed caller whose ring ran out", async () => {
    const call = await made("ringing");
    await people.ringOut(suite.pool, call.id);
    const { closed, other } = await closes(call, "caller");
    await expect.poll(other.calls).toEqual(["call.expired"]);
    await settle();
    expect(closed.frames).toEqual([]);
    expect(pushes).toEqual([{ account: call.callee.accountId, kind: "call.missed" }]);
  });

  it("pushes no missed call to a closed callee when the sweep expires the held row later", async () => {
    const call = await made("ringing");
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await people.ringOut(holder, call.id);
      expect(await close(call.callee)).toBe(201);
      expect((await stored(call.id)).state).toBe("ringing");
      await holder.query("COMMIT");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await expireRingingCalls(services);
    await settle();
    expect((await stored(call.id)).state).toBe("expired");
    expect(pushes).toEqual([]);
  });

  it("still pushes a missed call exactly once when nobody is closed", async () => {
    const call = await made("ringing");
    await people.ringOut(suite.pool, call.id);
    await expireRingingCalls(services);
    await settle();
    expect(pushes).toEqual([{ account: call.callee.accountId, kind: "call.missed" }]);
  });

  it("still pushes the missed call to a suspended callee", async () => {
    const call = await made("ringing");
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId]);
    await people.ringOut(suite.pool, call.id);
    await expireRingingCalls(services);
    await settle();
    expect(pushes).toEqual([{ account: call.callee.accountId, kind: "call.missed" }]);
  });

  // F-T-041-1421: the push is checked on the delivery pool, as the other pushes are, so busy requests do not cost it. Four
  // pools as in production, and the app's own ring sweep.
  it("pushes the missed call while the requests' pool is used up, and none to a closed callee", async () => {
    const pool = (max: number) => createAppPool(suite.config.DATABASE_URL, max);
    const pools = { foreground: pool(2), maintenance: pool(3), delivery: pool(2), preAuth: pool(2) };
    const asked = vi.spyOn(pools.delivery, "query");
    const own = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pools, redisPrefix: suite.redisPrefix,
      media: idleMedia, push: { standard: push, voip: push as never }, maintenance: true });
    try {
      await own.ready();
      const theirs = callPeople(own, suite.pool);
      const ringing = async () => {
        const call = await theirs.friendCall("ringing");
        await expect.poll(() => pushes.some((sent) => sent.account === call.callee.accountId)).toBe(true);
        await settle();
        pushes.length = 0;
        return call;
      };
      const expired = (id: string) => expect.poll(async () => (await stored(id)).state, { timeout: 10_000 }).toBe("expired");

      const closed = await ringing();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await theirs.ringOut(holder, closed.id);
        expect(await close(closed.callee)).toBe(201);
        await holder.query("COMMIT");
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
      await expired(closed.id);
      await settle();
      expect(pushes).toEqual([]);

      const missed = await ringing();
      const taken = [await pools.foreground.connect(), await pools.foreground.connect()];
      try {
        await theirs.ringOut(suite.pool, missed.id);
        await expired(missed.id);
        await expect.poll(() => pushes).toEqual([{ account: missed.callee.accountId, kind: "call.missed" }]);
      } finally {
        for (const client of taken) client.release();
      }
      expect(asked.mock.calls.some(([sql]) => String(sql).startsWith("SELECT 1 FROM accounts WHERE id = $1 AND status"))).toBe(true);
    } finally {
      await own.close();
      await Promise.all(Object.values(pools).map((one) => one.end()));
    }
  });

  // F-T-041-1423: the call's row is taken after everything else that can wait (a rule that S6 builds on).
  it("takes the call's row only after the friend requests are ended", async () => {
    const call = await made("accepted");
    await people.askFriend(call.caller, await people.person());
    const reply = await people.whileHeld(
      (db) => db.query("SELECT 1 FROM friend_requests WHERE sender = $1 AND status = 'pending' FOR UPDATE",
        [call.caller.accountId]),
      () => close(call.caller),
      // Refused at once if the closing already had the row.
      () => suite.pool.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE NOWAIT", [call.id]));
    expect(reply).toBe(201);
    expect((await stored(call.id)).state).toBe("ended");
  });

  it("does not wait for a held call row, and the loop ends that call", async () => {
    const call = await made("accepted");
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const started = Date.now();
      expect(await close(call.caller)).toBe(201);
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(await stored(call.id)).toEqual({ state: "accepted", end_kind: null, rooms: 0 });
      expect(told(call.id)).toEqual([]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await mustEndPasses(services, new AbortController().signal)();
    await settle();
    expect((await stored(call.id)).state).toBe("ended");
    expect(told(call.id)).toEqual([call.caller.accountId, call.callee.accountId].sort());
  });

  const untouched = async (call: TestCall) => {
    await settle();
    expect(await stored(call.id)).toEqual({ state: "accepted", end_kind: null, rooms: 0 });
    expect(told(call.id)).toEqual([]);
    expect((await suite.pool.query("SELECT status FROM accounts WHERE id = $1", [call.caller.accountId])).rows)
      .toEqual([{ status: "active" }]);
  };

  it("leaves the call as it was when the handle of the new account is taken", async () => {
    const call = await made("accepted");
    expect(await close(call.caller, call.callee.handle)).toBe(409);
    await untouched(call);
  });

  it("leaves the call as it was, and tells nobody, when the commit fails after the call was ended", async () => {
    const call = await made("accepted");
    await suite.pool.query(`CREATE FUNCTION refuse_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no'; END $$`);
    await suite.pool.query(`CREATE CONSTRAINT TRIGGER refuse_commit AFTER UPDATE ON calls DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION refuse_commit()`);
    try {
      expect(await close(call.caller)).toBe(500);
    } finally {
      await suite.pool.query("DROP TRIGGER refuse_commit ON calls");
      await suite.pool.query("DROP FUNCTION refuse_commit");
    }
    await untouched(call);
  });
});
