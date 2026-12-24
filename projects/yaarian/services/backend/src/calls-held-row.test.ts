// T-041 S5c2 (design t041-s5-design.md section 5 and test 9): a block beside whoever holds the row of the running call.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { RoomServiceClient } from "livekit-server-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { mustEndPasses } from "./calls/must-end.js";
import { expireRingingCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { insertJoin, type World } from "./join-fixtures.js";
import { idleMedia } from "./pair-lock-harness.js";
import { processInboxEvent } from "./rooms/join-check.js";
import { HeldTooLong, liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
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
  const pushes = [vi.spyOn(Delivery.prototype, "standard"), vi.spyOn(Delivery.prototype, "voip")];
  const servers: Server[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    // The seeded practice calls are healthy: only what a test does may end one.
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    services = { pool: suite.pool, config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterAll(async () => {
    for (const spy of [events, ...pushes]) spy.mockRestore();
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    await app?.close();
    await suite?.close();
  }, 20_000);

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

  // The ring is delivered after the reply, and locks the call row on the way to its push. Only after that does nothing of
  // the call's making hold the row, which the ring sweep would then skip.
  const rung = (call: TestCall) => expect.poll(() => pushes[1]!.mock.calls.some(([account]) => account === call.callee.accountId),
    { timeout: 20_000 }).toBe(true);

  // F-T-041-1105: the ring sweep holds the row and no key, so only the row lock of the block orders the two.
  it("a block beside the ring sweep, which has written the row and not committed: one ending", async () => {
    const call = await people.friendCall("ringing");
    await rung(call);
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
      expect(block.seen.answered).toBe(true); // the held row is skipped, not waited for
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

  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const row = async (sql: string, id: string) => (await suite.pool.query(sql, [id])).rows[0] as unknown;
  // Every event to one of the two since `from`, as [what, who].
  const sent = (call: TestCall, from: number) => events.mock.calls.slice(from).flatMap(([accounts, body]) =>
    accounts.filter((id) => both(call).includes(id)).map((id) => [body.type, id]));

  it.each([
    ["an accepted call reads as a hang-up", "accepted", "caller", "ended", "call.ended"],
    ["a ring blocked by its caller reads as a cancel", "ringing", "caller", "cancelled", "call.cancelled"],
    ["a ring blocked by its callee reads as a decline", "ringing", "callee", "declined", "call.declined"],
  ] as const)("a held row: the block is stored and says nothing to the other; then %s", async (_name, from, by, end, type) => {
    // First what making the call sends must be out: the ring's push, and for an accepted call its event. The accept comes
    // after the push: a ring that is accepted before it has gone out sends none (F-T-041-1363).
    const call = await people.friendCall("ringing");
    await rung(call);
    if (from === "accepted") {
      expect((await people.action(call.callee, call.id, "accept")).statusCode).toBe(200);
      await expect.poll(() => new Set(events.mock.calls.filter(([, body]) => body.type === "call.accepted" && body.callId === call.id)
        .flatMap(([accounts]) => accounts))).toEqual(new Set(both(call)));
    }
    const [blocker, other] = by === "caller" ? [call.caller, call.callee] : [call.callee, call.caller];
    const seen = events.mock.calls.length;
    const before = pushes.map((push) => push.mock.calls.length);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [call.id]);
      expect((await people.block(blocker, other)).statusCode).toBe(204);
      await pass(); // the loop leaves a held row for later
      expect(await state(call)).toBe(from);
      await expect.poll(() => sent(call, seen)).toEqual([["block.applied", blocker.accountId]]);
      expect(pushes.map((push) => push.mock.calls.length)).toEqual(before);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    await pass();
    expect(await state(call)).toBe(end);
    await expect.poll(() => sent(call, seen).slice(1).sort()).toEqual(both(call).map((id) => [type, id]));
  });

  // S5b (the token and the accept refuse a blocked pair without the loop) is merged in.
  const S5B_MERGED = true;
  it.skipIf(!S5B_MERGED)("[needs S5b] after the block the token is refused while the row is held, and so is the accept", async () => {
    const [live, ring] = [await people.friendCall("ringing"), await people.friendCall("ringing")];
    // The rings' pushes hold the rows for a moment, and a block behind such a push waits up to 12 s (F-T-041-1741). The
    // accept comes after the push, as below.
    for (const call of [live, ring]) await rung(call);
    expect((await people.action(live.callee, live.id, "accept")).statusCode).toBe(200);
    await expect.poll(() => events.mock.calls.some(([, body]) => body.type === "call.accepted" && body.callId === live.id))
      .toBe(true);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = ANY($1) FOR NO KEY UPDATE", [[live.id, ring.id]]);
      for (const call of [live, ring]) expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
      const token = await people.send("POST", `/v1/calls/${live.id}/token`, live.callee);
      expect([token.statusCode, token.json()]).toEqual([403, { error: "not_accepted" }]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    const accept = await people.action(ring.callee, ring.id, "accept");
    expect([accept.statusCode, accept.json()]).toEqual([409, { error: "not_accepted" }]);
  }, 10_000); // under the 12 s that a block waits behind a ring's push that was not waited for

  // A LiveKit with one room, which answers after `ms` and notes what it was asked. `gone`: DeleteRoom answers not_found.
  const liveKit = async (name: string, sid: string, ms: number, gone = false) => {
    const asked: string[] = [];
    let there = true;
    const server = createServer((request, response) => {
      const method = request.url!.split("/").pop()!;
      asked.push(method);
      request.resume();
      setTimeout(() => {
        if (method === "DeleteRoom") there = false;
        response.statusCode = gone && method === "DeleteRoom" ? 404 : 200;
        response.end(JSON.stringify(response.statusCode === 404 ? { code: "not_found" }
          : method === "ListRooms" ? { rooms: there ? [{ name, sid, metadata: "n" }] : [] } : {}));
      }, ms);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { asked, media: liveKitMedia({ ...suite.config, LIVEKIT_URL: url }) };
  };
  // A practice call with its room and its two participants.
  const seeded = async (options: Parameters<typeof people.practiceCall>[0] = {}) => {
    const [sid, nonce] = [`RM_${randomUUID()}`, newOpaqueId("room")];
    const call = await people.practiceCall({ ...options, roomSid: sid, roomNonce: nonce });
    // A practice join wants both emails confirmed.
    await suite.pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)",
      [[call.caller.accountId, call.callee.accountId]]);
    const identity = { caller: newOpaqueId("cp"), callee: newOpaqueId("cp") };
    await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)",
      [call.id, call.caller.accountId, identity.caller, call.callee.accountId, identity.callee]);
    return { ...call, sid, nonce, identity };
  };
  // The call's room is now the one and only clean-up that is due: a repair of `staleSid`, or a whole close.
  const due = async (call: { id: string }, staleSid: string | null) => {
    await suite.pool.query("DELETE FROM room_cleanup");
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, staleSid]);
  };
  const clean = (media: Services["media"], more: Partial<Services> = {}) => retryRoomCleanup({ ...services, media, ...more });
  const record = (id: string) => row(`SELECT attempts, retry_at > clock_timestamp() + interval '3 seconds'
    AND retry_at <= clock_timestamp() + interval '5 seconds' AS paused FROM room_cleanup WHERE call_id = $1`, id);
  // The clock of the 4 s jumps at every look, so a live call's pass has no time left at its first request.
  const late = async (work: () => Promise<unknown>) => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 5_000));
    try { await work(); } finally { clock.mockRestore(); }
  };

  it("test 9a: a block while a repair holds the row is stored at once, and the loop ends the call afterwards", async () => {
    const call = await seeded();
    // A join of the callee, with LiveKit listing the call's room.
    const listed = { ...idleMedia, rooms: async () => [{ name: call.id, sid: call.sid, metadata: call.nonce }] };
    const join = async () => processInboxEvent({ ...services, media: listed }, (await insertJoin(suite.pool, call as unknown as World)).id);
    expect(await join()).toBe("allowed");
    await due(call, call.sid);
    const livekit = await liveKit(call.id, call.sid, 1_600);
    const repair = watched(clean(livekit.media));
    await expect.poll(() => livekit.asked.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    await pass();
    expect([repair.seen.answered, await state(call)]).toEqual([false, "accepted"]);
    await repair.reply;
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true }); // cut off after the list, not counted
    expect(await join()).toBe("denied");
    await pass();
    expect(await row("SELECT state, end_kind FROM calls WHERE id = $1", call.id)).toEqual({ state: "ended", end_kind: "blocked" });
  });

  it("test 9b: a block behind the other's waiting hang-up gets through, as the repair lets go before DeleteRoom", async () => {
    const call = await seeded();
    await due(call, call.sid);
    const livekit = await liveKit(call.id, call.sid, 1_600);
    let holder = 0; // the backend of the repair, which holds the row
    const pool = { query: suite.pool.query.bind(suite.pool), connect: async () => {
      const client = await suite.pool.connect();
      holder = await own(client);
      return client;
    } } as unknown as Services["pool"];
    const repair = clean(livekit.media, { pool });
    await expect.poll(() => livekit.asked.length, { timeout: 10_000 }).toBeGreaterThan(0);
    const hangUp = people.action(call.callee, call.id, "end").then((reply) => reply.statusCode);
    let hanging: number | undefined;
    await expect.poll(async () => (hanging = await waiting(holder)), { timeout: 10_000 }).toBeDefined();
    const block = people.block(call.caller, call.callee).then((reply) => reply.statusCode);
    await expect.poll(() => waiting(hanging!), { timeout: 10_000 }).toBeDefined();
    expect(await Promise.all([hangUp, block])).toEqual([200, 204]);
    await repair;
    expect(livekit.asked).toEqual(["ListRooms", "RemoveParticipant", "RemoveParticipant", "ListRooms"]);
  });

  it("asks before every request of a close: with leave for k requests LiveKit gets k", async () => {
    for (let leave = 0; leave <= 6; leave++) {
      const { asked, media } = await liveKit("call_a", "RM_a", 0, true);
      let asks = 0;
      const closing = media.close("call_a", ["one", "two"], "RM_a", () => asks++ < leave);
      if (leave < 6) await expect(closing).rejects.toBeInstanceOf(HeldTooLong);
      else await closing;
      expect(asked).toHaveLength(leave);
    }
  });

  it.each(["a stale room", "a whole close", "a create not yet seen", "a ringing call"])("no time left (%s): nothing asked, no attempt, a pause", async (kind) => {
    const ringing = async () => {
      const made = await people.friendCall("ringing");
      await rung(made); // the ring's push holds the row for a moment
      return { ...made, sid: "RM_ring" };
    };
    const call = kind === "a ringing call" ? await ringing() : await seeded();
    await due(call, kind === "a stale room" ? call.sid : null);
    if (kind === "a create not yet seen") {
      await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,'room_x','repair','sending')", [call.id]);
    }
    const livekit = await liveKit(call.id, call.sid, 0);
    await late(() => clean(livekit.media));
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true });
    await clean(livekit.media); // at once again: not due, so no tight loop
    expect(livekit.asked).toEqual([]);
  });

  // F-T-041-1343: a pass that had to wait for the row still has its whole time once it holds it.
  it("counts the 4 s from the moment the row is taken, not from the wait for it", async () => {
    const call = await seeded();
    await due(call, null);
    const livekit = await liveKit(call.id, call.sid, 0);
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const pass = clean(livekit.media);
      await expect.poll(async () => waiting(await own(holder)), { timeout: 10_000 }).toBeDefined();
      now = 10_000; // ten seconds went by in the wait
      await holder.query("COMMIT");
      await pass;
    } finally {
      clock.mockRestore();
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(livekit.asked).toEqual(["RemoveParticipant", "RemoveParticipant", "DeleteRoom", "ListRooms"]);
    expect(await record(call.id)).toBeUndefined();
  });

  // A pool whose reply "the row is yours" arrives 600 ms late: the row is held, and the server does not know it yet.
  const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 600));
  const lateReply = () => ({ query: suite.pool.query.bind(suite.pool), connect: async () => {
    const client = await suite.pool.connect();
    return { release: (error?: Error) => client.release(error), query: async (text: string, values?: unknown[]) => {
      const reply = await client.query(text, values);
      if (text.includes("FOR NO KEY UPDATE")) await slow();
      return reply;
    } };
  } }) as unknown as Services["pool"];
  // Runs `work` with `wait` before each request is signed, which learns what LiveKit is allowed by it.
  const signing = async (wait: (grant: { roomCreate?: boolean; roomAdmin?: boolean }) =>Promise<void> | void, work: () => Promise<unknown>) => {
    const sign = RoomServiceClient.prototype.authHeader;
    const spy = vi.spyOn(RoomServiceClient.prototype, "authHeader").mockImplementation(
      async function (this: RoomServiceClient, ...args) {
        await wait(args[0]);
        return sign.apply(this, args);
      });
    try { await work(); } finally { spy.mockRestore(); }
  };

  // F-T-041-1361, 1362: DeleteRoom comes up three answers after the reply, and with 600 ms more it would go out later than
  // 4 s after the row was taken. With the reply late, answers of 1.2 s. With the signing late, 1.1 s: without the delay
  // DeleteRoom would then still go out, so the delay is what stops it (F-T-041-1641).
  it.each(["the database's reply", "the signing"])("does not ask for DeleteRoom when %s is 600 ms late", async (what) => {
    const call = await seeded();
    await due(call, call.sid);
    const reply = what !== "the signing";
    const livekit = await liveKit(call.id, call.sid, reply ? 1_200 : 1_100);
    await signing(async (grant) => { if (!reply && grant.roomCreate) await slow(); },
      () => clean(livekit.media, reply ? { pool: lateReply() } : {}));
    expect(livekit.asked).not.toContain("DeleteRoom");
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true });
  });

  // The limit is 4 s less 0.5 s for a slow reply, counted from the reply, and asked after the signing. The clock stands
  // still until a request is being signed, and then reads `at`.
  it.each(["a stale room", "a whole close", "a create not yet seen"])("%s: a request signed 3,499 ms after the reply goes out, one signed 3,500 ms after it does not", async (kind) => {
    const call = await seeded();
    await due(call, kind === "a stale room" ? call.sid : null);
    if (kind === "a create not yet seen") {
      await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,$2,'repair','sending')",
        [call.id, newOpaqueId("room")]);
    }
    const livekit = await liveKit(call.id, call.sid, 0);
    const signedAt = async (at: number) => {
      let now = 0;
      const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
      try { await signing(() => { now = at; }, () => clean(livekit.media)); } finally { clock.mockRestore(); }
    };
    await signedAt(3_500);
    expect(livekit.asked).toEqual([]);
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true });
    await suite.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp()");
    await signedAt(3_499);
    expect(livekit.asked.length).toBeGreaterThan(0);
  });

  // F-T-041-1661: the removals are signed too late, and the request after them could not even be signed.
  it.each(["a stale room", "a whole close"])("%s: removals out of time pause, also when the next signing fails", async (kind) => {
    const call = await seeded();
    await due(call, kind === "a stale room" ? call.sid : null);
    const livekit = await liveKit(call.id, call.sid, 0);
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      await signing((grant) => {
        if (grant.roomAdmin) now = 3_500;
        else if (now > 0) throw new Error("signing failed");
      }, () => clean(livekit.media));
    } finally {
      clock.mockRestore();
    }
    expect(livekit.asked).not.toContain("RemoveParticipant");
    expect(await record(call.id)).toEqual({ attempts: 0, paused: true });
  });

  it("a pause raises the alert by age as any pass does, and by attempts only when LiveKit itself fails", async () => {
    let warned = 0;
    const more = { config: { ...services.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 1 }, warnRoomCleanup: () => { warned++; } };
    const fails = async () => { throw new Error("down"); };
    const down = { ...idleMedia, probe: fails, close: fails };
    const call = await seeded();
    await due(call, call.sid);
    await late(() => clean(down, more));
    expect(warned).toBe(0);
    await suite.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp()");
    await clean(down, more);
    expect([warned, await record(call.id)]).toEqual([1, { attempts: 1, paused: false }]);
    await due(call, call.sid);
    await suite.pool.query("UPDATE room_cleanup SET created_at = clock_timestamp() - interval '1 hour'");
    await late(() => clean(down, more));
    expect(warned).toBe(2);
  });

  it("an ended call's close is not cut off by the time it took", async () => {
    const call = await seeded({ state: "ended", endKind: "hangup", endedAt: new Date() });
    await due(call, null);
    const livekit = await liveKit(call.id, call.sid, 0);
    await late(() => clean(livekit.media));
    expect(livekit.asked).toEqual(["RemoveParticipant", "RemoveParticipant", "DeleteRoom", "ListRooms"]);
    expect(await record(call.id)).toBeUndefined();
  });
});
