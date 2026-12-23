// T-041 S5c2 (design t041-s5-design.md section 5 and test 9): a block beside whoever holds the row of the running call.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { expireRingingCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { callPeople, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];

describe.skipIf(skipDbTests)("T-041 S5c2 a block and a held call row (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const events = vi.spyOn(Delivery.prototype, "event");
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterAll(async () => { events.mockRestore(); await app?.close(); await suite?.close(); }, 20_000);

  const state = async (call: TestCall) => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
  // Who was told that this call is over, once for each time.
  const ended = (call: TestCall) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id && ENDS.includes(body.type))
    .flatMap(([accounts]) => accounts).sort();
  const both = (call: TestCall) => [call.caller.accountId, call.callee.accountId].sort();
  const waiting = async (holder: number) => (await suite.pool.query<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holder])).rows[0]?.pid;
  const own = async (db: { query: (sql: string) => Promise<{ rows: unknown[] }> }) =>
    ((await db.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number }).pid;
  // A request, and whether it has been answered.
  const watched = <T>(request: PromiseLike<T>) => {
    const seen = { answered: false };
    return { seen, reply: Promise.resolve(request).finally(() => { seen.answered = true; }) };
  };

  // F-T-041-1105: the ring sweep holds the row and no key, so only the row lock of the block orders the two.
  it("a block beside the ring sweep, which has written the row and not committed: one ending", async () => {
    const call = await people.friendCall("ringing");
    await people.ringOut(suite.pool, call.id);
    await suite.pool.query(`CREATE FUNCTION hold_sweep() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('${suite.redisPrefix}'), 1); RETURN NEW; END $$`);
    await suite.pool.query(`CREATE TRIGGER hold_sweep AFTER UPDATE ON calls FOR EACH ROW
      WHEN (OLD.id = '${call.id}' AND NEW.state = 'expired') EXECUTE FUNCTION hold_sweep()`);
    const gate = await suite.pool.connect();
    try {
      await gate.query("SELECT pg_advisory_lock(hashtext($1), 1)", [suite.redisPrefix]);
      const sweep = expireRingingCalls(services);
      let sweeping: number | undefined;
      await expect.poll(async () => (sweeping = await waiting(await own(gate))), { timeout: 10_000 }).toBeDefined();
      const block = watched(people.block(call.caller, call.callee));
      await expect.poll(async () => block.seen.answered || await waiting(sweeping!) !== undefined, { timeout: 10_000 }).toBe(true);
      await gate.query("SELECT pg_advisory_unlock(hashtext($1), 1)", [suite.redisPrefix]);
      expect((await block.reply).statusCode).toBe(204);
      await sweep;
    } finally {
      await gate.query("SELECT pg_advisory_unlock_all()");
      gate.release();
      await suite.pool.query("DROP TRIGGER hold_sweep ON calls; DROP FUNCTION hold_sweep");
    }
    expect(await state(call)).toBe("expired");
    await expect.poll(() => ended(call)).toEqual(both(call));
  });

  // A guard only: the hang-up holds the pair key, so the block waits for that key and never gets as far as the row.
  it("a block beside a hang-up that waits for the held row: the hang-up's ending, one only", async () => {
    const call = await people.friendCall("accepted");
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const hangUp = watched(people.action(call.callee, call.id, "end"));
      let hanging: number | undefined;
      await expect.poll(async () => (hanging = await waiting(await own(holder))), { timeout: 10_000 }).toBeDefined();
      const block = watched(people.block(call.caller, call.callee));
      await expect.poll(() => waiting(hanging!), { timeout: 10_000 }).toBeDefined();
      await holder.query("COMMIT");
      expect([(await hangUp.reply).statusCode, (await block.reply).statusCode]).toEqual([200, 204]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await state(call)).toBe("ended");
    await expect.poll(() => ended(call)).toEqual(both(call));
  });
});
