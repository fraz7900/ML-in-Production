import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { postSigned } from "@src/join-fixtures.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { joinChecker, retryInbox } from "@src/rooms/join-check.js";
import { retryRoomCleanup } from "@src/rooms/media.js";
import { createOccupancy } from "@src/rooms/occupancy.js";
import { buildWebhookApp } from "@src/rooms/webhook.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const setLine = (hours: number) => suite.pool.query("UPDATE erase_line SET line = now() - $1 * interval '1 hour'", [hours]);
async function ended() {
  const call = await people.friendCall("ringing");
  expect((await people.action(call.callee, call.id, "decline")).statusCode).toBe(200);
  const pair = call.friendshipId!;
  // Only a room token writes a participant row, so a declined call has none of its own.
  await suite.pool.query("INSERT INTO call_participants (call_id, account_id, identity) VALUES ($1,$2,md5($1||$2)),($1,$3,md5($1||$3))",
    [call.id, call.caller.accountId, call.callee.accountId]);
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [pair]);
  return { ...call, step: () => eraseCallStep(suite.pool, pair) };
}
async function expectGone(id: string) {
  const { rows } = await suite.pool.query(`SELECT EXISTS (SELECT 1 FROM call_refs WHERE id = $1) AS ref,
    EXISTS (SELECT 1 FROM calls WHERE id = $1) AS call, EXISTS (SELECT 1 FROM call_participants WHERE call_id = $1) AS participant`, [id]);
  expect(rows).toEqual([{ ref: true, call: false, participant: false }]);
}
const twoWaiters = () => expect.poll(async () => (await suite.pool.query(`SELECT 1 FROM pg_stat_activity
  WHERE application_name = current_schema() AND cardinality(pg_blocking_pids(pid)) > 0`)).rowCount, { interval: 5 }).toBe(2);

it.each([["report", true], ["report", false], ["block", true], ["block", false]] as const)(
  "%s overlapping erasure (erase first %s)", async (operation, eraseFirst) => {
    const call = await ended();
    await setLine(operation === "report" && !eraseFirst ? 50 : 48);
    const request = () => operation === "report" ? people.send("POST", "/v1/reports", call.callee,
      { callId: call.id, targetAccountId: call.caller.accountId, context: "call", category: "other" })
      : people.block(call.callee, call.caller);
    const hold = eraseFirst ? "SELECT id FROM calls WHERE id = $1 FOR UPDATE"
      : operation === "report" ? "LOCK TABLE reports IN SHARE MODE" : "LOCK TABLE blocks IN SHARE MODE";
    type Answer = Awaited<ReturnType<typeof request>> | Awaited<ReturnType<typeof call.step>>;
    let second: PromiseLike<Answer> | undefined;
    const first = await people.whileHeld<Answer>((db) => db.query(hold, eraseFirst ? [call.id] : []),
      () => eraseFirst ? call.step() : request(), async () => {
        if (operation === "report" && !eraseFirst) await setLine(48);
        second = eraseFirst ? Promise.resolve(request()) : call.step();
        await twoWaiters();
      });
    const [erased, response] = eraseFirst ? [first, await second] : [await second, first];
    expect(erased).toEqual({ status: "deleted_batch", deleted: 1 });
    expect(response).toMatchObject({ statusCode: operation === "report" && eraseFirst ? 404 : 204 });
    await expectGone(call.id);
    if (operation === "report" && !eraseFirst) {
      const { rows } = await suite.pool.query("SELECT call_kind, call_at, call_answered, call_caller FROM reports WHERE call_id = $1", [call.id]);
      expect(rows).toEqual([{ call_kind: "friend", call_at: expect.any(Date), call_answered: false, call_caller: call.caller.accountId }]);
    }
  });

it.each([true, false])("a signed room webhook overlaps erasure (erase reaches DELETE first %s)", async (eraseFirst) => {
  const call = await ended();
  await setLine(48);
  const room = { name: call.id, sid: "RM_overlap", metadata: "" };
  let rooms = [room];
  const on: Services = { ...suite, media: { ...idleMedia, rooms: async () => rooms, close: async () => { rooms = []; } },
    delivery: new Delivery(undefined), rate: {} as Services["rate"], warnRoomCleanup: () => undefined };
  const web = buildWebhookApp({ ...on, ...joinChecker(on) });
  await web.listen({ host: "127.0.0.1", port: 0 });
  const event = { id: `EV_${randomUUID()}`, event: "room_started", createdAt: Math.floor(Date.now() / 1000), room };
  if (eraseFirst) await suite.pool.query(`CREATE FUNCTION s5_web_gate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    PERFORM pg_advisory_xact_lock(105052, 501); RETURN NULL; END $$;
    CREATE TRIGGER s5_web_gate AFTER DELETE ON calls FOR EACH STATEMENT EXECUTE FUNCTION s5_web_gate()`);
  let sent: ReturnType<typeof postSigned> | undefined;
  try {
    const result = await people.whileHeld((db) => eraseFirst ? db.query("SELECT pg_advisory_xact_lock(105052, 501)")
      : db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]), call.step, async () => {
      sent = postSigned((web.server.address() as AddressInfo).port, event);
      await expect.poll(async () => (await suite.pool.query("SELECT 1 FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'",
        [event.id])).rowCount, { interval: 5 }).toBe(1);
    });
    expect(result.status).toBe(eraseFirst ? "deleted_batch" : "waits_for_room");
    expect((await sent)?.status).toBe(204);
    await retryInbox(on);
    if (!eraseFirst) {
      // The late message queues a clean-up that starts by itself after its commit. The step may only delete once that record is gone.
      const left = async () => (await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.id])).rowCount;
      await retryRoomCleanup(on);
      await expect.poll(left, { interval: 5 }).toBe(0);
      expect(rooms).toEqual([]);
      expect((await call.step()).status).toBe("deleted_batch");
    }
    await expectGone(call.id);
    expect(rooms).toEqual([]);
  } finally {
    await web.close();
    if (eraseFirst) await suite.pool.query("DROP TRIGGER s5_web_gate ON calls; DROP FUNCTION s5_web_gate()");
  }
});

it.each([true, false])("an occupancy pass overlaps the transition to terminal and erasure (pass first %s)", async (passFirst) => {
  const call = await people.friendCall("accepted");
  const on: Services = { ...suite, media: idleMedia, delivery: new Delivery(undefined), rate: {} as Services["rate"],
    warnRoomCleanup: () => undefined };
  const occupancy = createOccupancy();
  const pass = () => occupancy.pass(on);
  const endAndErase = async () => {
    expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
    await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [call.friendshipId]);
    await setLine(48);
    expect((await eraseCallStep(suite.pool, call.friendshipId!)).status).toBe("deleted_batch");
  };
  if (passFirst) {
    let continuePass!: () => void, asked!: () => void;
    const release = new Promise<void>((resolve) => { continuePass = resolve; });
    const observed = new Promise<void>((resolve) => { asked = resolve; });
    on.media = { ...idleMedia, rooms: async () => { asked(); await release; return []; } };
    const running = pass();
    try { await observed; await endAndErase(); } finally { continuePass(); await running; }
  } else {
    await endAndErase();
    await pass();
  }
  await expectGone(call.id);
});

it("rolls back a killed database session mid-batch and restarts from each preceding commit", async () => {
  const call = await ended();
  const { pool } = suite;
  await setLine(48);
  await pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
    SELECT 'call_' || md5(id || i), friendship_id, caller, callee, state, created_at, ring_expires_at
    FROM calls CROSS JOIN generate_series(1, 119) i WHERE id = $1`, [call.id]);
  await pool.query(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT c.id, p.account_id, md5(c.id || p.account_id) FROM calls c JOIN call_participants p ON p.call_id = $1
    WHERE c.id <> $1 AND c.friendship_id = $2`, [call.id, call.friendshipId]);
  await pool.query(`CREATE FUNCTION s5_kill_gate() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    PERFORM pg_advisory_xact_lock(105052, 502); RETURN NULL; END $$;
    CREATE TRIGGER s5_kill_gate AFTER DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION s5_kill_gate()`);
  const remaining = async () => (await pool.query(`SELECT count(DISTINCT c.id)::int AS calls, count(p.call_id)::int AS participants
    FROM calls c LEFT JOIN call_participants p ON p.call_id = c.id WHERE c.friendship_id = $1`, [call.friendshipId])).rows[0];
  try {
    for (const [before, deleted] of [[120, 50], [70, 50], [20, 20]] as const) {
      const gate = await pool.connect();
      try {
        await gate.query("BEGIN");
        await gate.query("SELECT pg_advisory_xact_lock(105052, 502)");
        const gatePid = (await gate.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
        const killed = expect(call.step()).rejects.toMatchObject({ code: "57P01" });
        const waiting = async () => (await pool.query<{ pid: number }>(`SELECT pid FROM pg_stat_activity
          WHERE application_name = current_schema() AND $1 = ANY(pg_blocking_pids(pid))
          AND query LIKE 'DELETE FROM call_participants %'`, [gatePid])).rows;
        await expect.poll(async () => (await waiting()).length, { interval: 5 }).toBe(1);
        const { pid } = (await waiting())[0]!;
        expect((await pool.query("SELECT pg_terminate_backend($1) AS terminated", [pid])).rows[0].terminated).toBe(true);
        await killed;
        expect(await remaining()).toEqual({ calls: before, participants: before * 2 });
      } finally { await gate.query("ROLLBACK"); gate.release(); }
      expect(await call.step()).toEqual({ status: "deleted_batch", deleted });
      expect(await remaining()).toEqual({ calls: before - deleted, participants: (before - deleted) * 2 });
    }
  } finally { await pool.query("DROP TRIGGER s5_kill_gate ON call_participants; DROP FUNCTION s5_kill_gate()"); }
  expect(await call.step()).toEqual({ status: "nothing_left", deleted: 0 });
});

it("propagates PostgreSQL 57014 and leaves the batch intact when the one-second budget expires", async () => {
  const call = await ended();
  await setLine(48);
  await suite.pool.query(`CREATE FUNCTION s5_expire() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    PERFORM pg_sleep(2); RETURN NULL; END $$;
    CREATE TRIGGER s5_expire AFTER DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION s5_expire()`);
  try {
    await expect(call.step()).rejects.toMatchObject({ code: "57014" });
    expect((await suite.pool.query("SELECT 1 FROM calls WHERE id = $1", [call.id])).rowCount).toBe(1);
    expect((await suite.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [call.id])).rowCount).toBe(2);
  } finally { await suite.pool.query("DROP TRIGGER s5_expire ON call_participants; DROP FUNCTION s5_expire()"); }
  expect((await call.step()).status).toBe("deleted_batch");
  await expectGone(call.id);
});

it("waits while a clean-up record is there, and deletes once it is gone", async () => {
  const call = await ended();
  await setLine(48);
  await suite.pool.query("INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, now() + interval '1 hour')", [call.id]);
  expect(await call.step()).toEqual({ status: "waits_for_room", deleted: 0 });
  expect((await suite.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [call.id])).rowCount).toBe(2);
  await expect(suite.pool.query("DELETE FROM calls WHERE id = $1", [call.id])).rejects.toMatchObject({ code: "23503" });
  await suite.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
  expect((await call.step()).status).toBe("deleted_batch");
  await expectGone(call.id);
});
