// REVIEW T-041 S5c3a: the closing beside each other writer in an order forced with locks, never with sleeps. A gate inside
// the closing's own transaction (a trigger on `calls` or `room_cleanup`) stops it when it has ended the call and not committed.
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool, startServer } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];
const GATE = 41053;

describe("review S5c3a: forced orders", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let pool: Pool;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  let deadlocks = 0;
  const pushes: Array<{ account: string; kind: string }> = [];
  const events = vi.spyOn(Delivery.prototype, "event");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = createAppPool(suite.config.DATABASE_URL, 12);
    pool.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
    });
    const push = async (account: string, payload: { kind: string }) => { pushes.push({ account, kind: payload.kind }); };
    const fake = { standard: push, voip: push as never };
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool, redisPrefix: suite.redisPrefix, media: idleMedia, push: fake });
    await startServer(app, 0);
    people = callPeople(app, pool);
    services = { pool, config, delivery: new Delivery(fake), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
    await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // Waits for the gate when it is shut; the gate's key is taken shared and let go with the transaction.
    await pool.query(`CREATE FUNCTION gate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM pg_advisory_xact_lock_shared(${GATE}, hashtext(TG_TABLE_SCHEMA)); RETURN NULL; END $$`);
    await pool.query("CREATE TRIGGER gate AFTER INSERT ON room_cleanup FOR EACH ROW EXECUTE FUNCTION gate()");
  });
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app?.close(); await pool?.end(); await suite?.close(); });

  const waiting = async (holder: number) => (await suite.pool.query<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holder])).rows.map((row) => row.pid);
  const pidOf = async (client: PoolClient) => (await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
  const state = async (call: TestCall) => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
  const ended = (call: TestCall) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id && ENDS.includes(body.type))
    .flatMap(([accounts, body]) => accounts.map((id) => `${id === call.caller.accountId ? "caller" : "callee"} ${body.type}`)).sort();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

  // The gate is shut while `inside` runs: the first act is then stopped after it wrote the end, before its commit.
  async function gated(first: () => PromiseLike<{ statusCode: number }>, inside: (pid: number) => Promise<void>) {
    const gate = await suite.pool.connect();
    try {
      await gate.query(`SELECT pg_advisory_lock(${GATE}, hashtext(current_schema()))`);
      const running = Promise.resolve(first());
      let stopped: number | undefined;
      await expect.poll(async () => (stopped = (await waiting(await pidOf(gate)))[0]), { timeout: 10_000 }).toBeDefined();
      await inside(stopped!);
      await gate.query("SELECT pg_advisory_unlock_all()");
      return (await running).statusCode;
    } finally {
      await gate.query("SELECT pg_advisory_unlock_all()");
      gate.release();
    }
  }

  it.each([
    ["hang-up of the other", "accepted", "end", [503]],
    ["accept of the callee", "ringing", "accept", [409]],
    ["decline of the callee", "ringing", "decline", [409]],
  ] as const)("the closing first, the %s waits for it: the closing's ending, one only", async (_name, from, action, wanted) => {
    const call = await people.friendCall(from);
    await settle();
    const close = await people.closing(call.caller);
    let reply: Promise<number> | undefined;
    expect(await gated(close, async (pid) => {
      reply = people.action(call.callee, call.id, action).then((got) => got.statusCode);
      await expect.poll(() => waiting(pid)).not.toEqual([]);
    })).toBe(201);
    expect(wanted).toContain(await reply);
    await settle();
    expect(await state(call)).toBe(from === "accepted" ? "ended" : "cancelled");
    const type = from === "accepted" ? "call.ended" : "call.cancelled";
    expect(ended(call)).toEqual([`callee ${type}`, `caller ${type}`]);
    expect(deadlocks).toBe(0);
  });

  it("the closing first, a block by the other waits: 204, one end", async () => {
    const call = await people.practiceCall();
    const close = await people.closing(call.callee);
    let reply: Promise<number> | undefined;
    expect(await gated(close, async (pid) => {
      reply = people.block(call.caller, call.callee).then((got) => got.statusCode);
      await expect.poll(() => waiting(pid)).not.toEqual([]);
    })).toBe(201);
    expect(await reply).toBe(204);
    await settle();
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
    expect((await pool.query("SELECT end_kind FROM calls WHERE id = $1", [call.id])).rows).toEqual([{ end_kind: "hangup" }]);
  });

  it("the closing first, a token request of the other waits: refused as after a hang-up", async () => {
    const call = await people.friendCall("accepted");
    await settle();
    const close = await people.closing(call.callee);
    let reply: PromiseLike<{ statusCode: number; json: () => unknown }> | undefined;
    expect(await gated(close, async (pid) => {
      reply = people.send("POST", `/v1/calls/${call.id}/token`, call.caller);
      void reply.then(() => undefined);
      await expect.poll(() => waiting(pid)).not.toEqual([]);
    })).toBe(201);
    const got = await reply!;
    expect([got.statusCode, got.json()]).toEqual([403, { error: "not_accepted" }]);
  });

  it("the other's hang-up has written and not committed: the closing waits for the key and finds nothing to end", async () => {
    const call = await people.practiceCall();
    const close = await people.closing(call.caller);
    let closed: Promise<number> | undefined;
    const reply = await gated(() => people.action(call.callee, call.id, "end"), async (pid) => {
      closed = close().then((got) => got.statusCode);
      await expect.poll(() => waiting(pid), { timeout: 4_000 }).not.toEqual([]);
    });
    expect([200, 503]).toContain(reply);
    expect(await closed).toBe(201);
    await settle();
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
  });

  it("the ring sweep has written and not committed: the closing of the callee does not wait; one expiry, no missed call", async () => {
    const call = await people.friendCall("ringing");
    await settle();
    await people.ringOut(pool, call.id);
    pushes.length = 0;
    const close = await people.closing(call.callee);
    await gated(async () => { await expireRingingCalls(services); return { statusCode: 0 }; }, async (pid) => {
      const started = Date.now();
      expect((await close()).statusCode).toBe(201);
      expect(Date.now() - started).toBeLessThan(1_500);
      expect(await waiting(pid)).toEqual([]);
      expect(await state(call)).toBe("ringing");
    });
    await settle();
    expect(await state(call)).toBe("expired");
    expect(ended(call)).toEqual(["callee call.expired", "caller call.expired"]);
    expect(pushes.filter((sent) => sent.account === call.callee.accountId)).toEqual([]);
  });

  it("both people close at once: the first ends the call, the second finds none", async () => {
    const call = await people.practiceCall();
    const [one, two] = [await people.closing(call.caller), await people.closing(call.callee)];
    let second: Promise<number> | undefined;
    expect(await gated(one, async (pid) => {
      second = two().then((got) => got.statusCode);
      await expect.poll(() => waiting(pid)).not.toEqual([]);
    })).toBe(201);
    expect(await second).toBe(201);
    await settle();
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
    expect(deadlocks).toBe(0);
  });

  it("the must-end loop meets a closing in the middle: it lets go after 250 ms and ends nothing", async () => {
    const call = await people.practiceCall();
    await pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId]);
    const close = await people.closing(call.caller);
    expect(await gated(close, async () => { await mustEndPasses(services, new AbortController().signal)(); })).toBe(201);
    await mustEndPasses(services, new AbortController().signal)();
    await settle();
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
    expect((await pool.query("SELECT end_kind FROM calls WHERE id = $1", [call.id])).rows).toEqual([{ end_kind: "hangup" }]);
  });

  it("the time of the registration runs out after the call was ended: 503, everything as before, nobody told, and again works", async () => {
    const call = await people.friendCall("accepted");
    await settle();
    const close = await people.closing(call.caller);
    let code = 0;
    const started = Date.now();
    await gated(close, async () => { await new Promise((resolve) => setTimeout(resolve, 5_600)); }).then((got) => { code = got; });
    expect(code).toBe(503);
    expect(Date.now() - started).toBeLessThan(7_500);
    await settle();
    expect(await state(call)).toBe("accepted");
    expect(ended(call)).toEqual([]);
    expect((await pool.query("SELECT status FROM accounts WHERE id = $1", [call.caller.accountId])).rows).toEqual([{ status: "active" }]);
    expect((await close()).statusCode).toBe(201);
    await settle();
    expect(await state(call)).toBe("ended");
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
  }, 30_000);

  // The repair holds the row, the other's hang-up waits for it with the shared keys, the closing waits for its key.
  it("a repair holds the row and the other's hang-up waits: the closing gives up at its own limit, and nothing is half done", async () => {
    const call = await people.friendCall("accepted");
    await settle();
    const close = await people.closing(call.caller);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [call.id]);
      const hangUp = people.action(call.callee, call.id, "end").then((got) => got.statusCode);
      await expect.poll(async () => waiting(await pidOf(holder))).not.toEqual([]);
      const started = Date.now();
      const code = (await close()).statusCode;
      console.log("REVIEW closing behind a waiting hang-up:", code, Date.now() - started, "ms");
      expect(code).toBe(503);
      expect(Date.now() - started).toBeLessThan(6_500);
      await holder.query("COMMIT");
      expect([200, 503]).toContain(await hangUp);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect((await close()).statusCode).toBe(201);
    await settle();
    expect(ended(call)).toEqual(["callee call.ended", "caller call.ended"]);
    expect(deadlocks).toBe(0);
  }, 30_000);
});
