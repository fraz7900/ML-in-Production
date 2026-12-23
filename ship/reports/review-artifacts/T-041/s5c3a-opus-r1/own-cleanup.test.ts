// REVIEW T-041 S5c3a: "the closing beside the clean-up pass", each order forced with a lock or a barrier inside LiveKit's
// stand-in; and what the closing of ONE test shares with every other test file: the replacement key (0, 0), which belongs to
// the database and not to a schema. No lock here is held longer than a moment, because other suites use the same database.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("review S5c3a: the closing beside the clean-up pass", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const events = vi.spyOn(Delivery.prototype, "event");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    await app.ready();
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  });
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app?.close(); await suite?.close(); });

  const row = async (call: TestCall) => (await suite.pool.query(
    "SELECT state, end_kind, (SELECT count(*)::int FROM room_cleanup WHERE call_id = id) AS rooms FROM calls WHERE id = $1", [call.id])).rows[0] as unknown;
  const told = (call: TestCall) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id)
    .flatMap(([accounts]) => accounts).sort();
  const both = (call: TestCall) => [call.caller.accountId, call.callee.accountId].sort();
  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const setup = async () => {
    const call = await people.practiceCall();
    await suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [call.id]);
    return { call, close: await people.closing(call.caller) };
  };

  it("the clean-up holds the row in LiveKit's answer: the closing skips it, and one pass of the loop ends the call once", async () => {
    const { call, close } = await setup();
    let reached: () => void = () => undefined;
    let answer: () => void = () => undefined;
    const asked = new Promise<void>((resolve) => { reached = resolve; });
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    const cleaning = retryRoomCleanup({ ...services, media: { ...idleMedia, close: async () => { reached(); await answered; } } });
    await asked;
    expect((await close()).statusCode).toBe(201);
    expect(await row(call)).toEqual({ state: "accepted", end_kind: null, rooms: 1 });
    answer();
    await cleaning;
    await pass();
    expect(await row(call)).toEqual({ state: "ended", end_kind: "hangup", rooms: 1 });
    await expect.poll(() => told(call)).toEqual(both(call));
  });

  it("the closing has ended the call and not committed: the clean-up waits for the row, then closes the room of the ended call", async () => {
    const { call, close } = await setup();
    // The closing's own transaction stops at the clean-up record, which this connection holds.
    const holder = await suite.pool.connect();
    let cleaning: Promise<void> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM room_cleanup WHERE call_id = $1 FOR UPDATE", [call.id]);
      const mine = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      const behind = async (pid: number) => (await suite.pool.query<{ pid: number }>(
        "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows[0]?.pid;
      const closing = close().then((reply) => reply.statusCode);
      let closer: number | undefined;
      await expect.poll(async () => (closer = await behind(mine)), { interval: 10 }).toBeDefined();
      cleaning = retryRoomCleanup(services);
      await expect.poll(() => behind(closer!), { interval: 10 }).toBeDefined();
      await holder.query("COMMIT");
      expect(await closing).toBe(201);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await cleaning;
    await pass();
    expect(await row(call)).toEqual({ state: "ended", end_kind: "hangup", rooms: 0 });
    await expect.poll(() => told(call)).toEqual(both(call));
  });

  it("the closing waits for a replacement of ANOTHER schema: the key (0, 0) is one for the whole database", async () => {
    const { close } = await setup();
    const other = await isolatedDatabase();
    const holder = await other.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, 0)");
      const { pid, schema } = (await holder.query<{ pid: number; schema: string }>("SELECT pg_backend_pid() AS pid, current_schema() AS schema")).rows[0]!;
      const started = Date.now();
      const closing = close().then((reply) => reply.statusCode);
      const blocked = async () => (await suite.pool.query<{ query: string }>(
        "SELECT query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) AND application_name <> $2", [pid, ""])).rows.map((one) => one.query);
      await expect.poll(blocked, { interval: 10 }).toContain("SELECT pg_advisory_xact_lock(0, 0)");
      const held = Date.now() - started;
      await holder.query("COMMIT");
      expect(await closing).toBe(201);
      const mine = (await suite.pool.query<{ schema: string }>("SELECT current_schema() AS schema")).rows[0]!.schema;
      console.log("REVIEW key (0,0) held by", schema, "stopped a closing in", mine, "for", held, "ms");
      expect(schema).not.toBe(mine);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await other.close();
    }
  });
});
