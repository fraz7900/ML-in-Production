// T-041 S4c (design t041-s4-rooms.md, sections 3 and 8): who was in a practice call, and for how long. An allowed join opens
// a row, LiveKit's leave closes it, and a row left open ends as "unknown". A call between friends writes no row.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { createWorld, joinedEvent, postSigned } from "./join-fixtures.js";
import { closeAttendance, closeUnknownAttendance, openAttendance } from "./rooms/attendance.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

interface Practice { callId: string; sid: string; caller: string; callee: string }
interface Seat { account: string; identity: string; participant: string }

describe.skipIf(skipDbTests)("T-041 S4c: attendance of a practice call", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  const stub = roomStub();
  const removed: string[] = [];
  const lines: string[] = [];
  const push = { standard: async () => undefined, voip: async () => undefined };
  const options = () => ({ config: { ...suite.config, LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 }, pool: suite.pool,
    redisPrefix: suite.redisPrefix, media: { ...stub.media, remove: async (_room: string, identity: string) => { removed.push(identity); } },
    push, log: (line: string) => lines.push(line) });
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;

  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp(options());
    await app.ready();
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterEach(() => { removed.length = 0; lines.length = 0; });
  afterAll(async () => { await app?.close(); await suite?.close(); }, 30_000);

  async function account(): Promise<string> {
    const id = newOpaqueId("acct");
    const handle = `at${randomUUID().replaceAll("-", "").slice(0, 14).replace(/[0-9]/g, (digit) => "ghijklmnop"[Number(digit)]!)}`;
    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult, email_confirmed_at)
      VALUES ($1, $2, '2026-12-16', true, clock_timestamp())`, [id, handle]);
    return id;
  }
  async function practice(): Promise<Practice> {
    const [caller, callee] = [await account(), await account()];
    const nonce = newOpaqueId("room");
    const sid = `RM_${randomUUID()}`;
    const { callId } = await seedPracticeCall(suite.pool, caller, callee, { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date() });
    stub.rooms.set(callId, { nonce, sid });
    return { callId, sid, caller, callee };
  }
  async function seat(call: Practice, who: "caller" | "callee", participant = `PA_${randomUUID()}`): Promise<Seat> {
    const [row] = await sql(`INSERT INTO call_participants VALUES ($1, $2, $3)
      ON CONFLICT (call_id, account_id) DO UPDATE SET identity = call_participants.identity RETURNING identity`,
    [call.callId, call[who], newOpaqueId("cp")]);
    return { account: call[who], identity: (row as { identity: string }).identity, participant };
  }

  // A LiveKit event to the app's own webhook listener, always answered 204. The join is decided before the reply.
  async function send(event: "participant_joined" | "participant_left", call: { callId: string; sid: string }, who: Omit<Seat, "account">) {
    const id = `EV_${randomUUID()}`;
    const reply = await postSigned(app.webhookAddress()!.port, { id, event, createdAt: Math.floor(Date.now() / 1000),
      room: { name: call.callId, sid: call.sid }, participant: { identity: who.identity, sid: who.participant } });
    expect(reply.status).toBe(204);
    return id;
  }
  const rows = (call: Practice) => sql(`SELECT account_id, room_sid, participant_sid, joined_at, left_at, left_source
    FROM call_attendance WHERE call_id = $1 ORDER BY joined_at`, [call.callId]);
  const open = (who: Seat, call: Practice) =>
    ({ account_id: who.account, room_sid: call.sid, participant_sid: who.participant, joined_at: expect.any(Date), left_at: null, left_source: null });
  // What became of a join: an allowed one is done and was never turned into a removal.
  const verdict = async (event: string) => (await sql("SELECT work, state FROM livekit_inbox WHERE event_id = $1", [event]))[0];
  // The call started two hours ago and ended one hour ago.
  const endedAnHourAgo = (call: Practice) => sql(`UPDATE calls SET state = 'ended', end_kind = 'hangup', accept_session_digest = NULL,
    created_at = clock_timestamp() - interval '2 hours', accepted_at = clock_timestamp() - interval '2 hours',
    planned_end_at = clock_timestamp() - interval '90 minutes', ended_at = clock_timestamp() - interval '1 hour' WHERE id = $1`, [call.callId]);
  const joinedEarlier = (call: Practice) =>
    sql("UPDATE call_attendance SET joined_at = clock_timestamp() - interval '100 minutes' WHERE call_id = $1", [call.callId]);
  const endOf = async (call: Practice) => (await sql("SELECT ended_at FROM calls WHERE id = $1", [call.callId]))[0]!.ended_at as Date;

  it("S4c-1: an allowed join opens one row for that connection, and a second decision adds none", async () => {
    const call = await practice();
    const [a, b] = [await seat(call, "caller"), await seat(call, "callee")];
    await send("participant_joined", call, a);
    const [first] = await rows(call);
    for (const who of [b, a]) await send("participant_joined", call, who);
    expect(await rows(call)).toEqual([open(a, call), open(b, call)]);
    expect((await rows(call))[0]).toEqual(first);
    expect(removed).toEqual([]);
  });

  it("S4c-1: a row that the table refuses keeps the join allowed, removes nobody and logs one fixed code", async () => {
    const call = await practice();
    const bad = await seat(call, "callee", "PA_has space");
    expect(await verdict(await send("participant_joined", call, bad))).toEqual({ work: "check", state: "done" });
    expect(removed).toEqual([]);
    expect(await rows(call)).toEqual([]);
    expect(lines.map((line) => JSON.parse(line) as object)).toEqual([{ error: "attendance_unwritten" }]);
  });

  it("S4c-2: hang-up, then a leave an hour later: the leaving time is the call's end", async () => {
    const call = await practice();
    const a = await seat(call, "caller");
    await send("participant_joined", call, a);
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    await send("participant_left", call, a);
    expect(await rows(call)).toEqual([{ ...open(a, call), left_at: await endOf(call), left_source: "event" }]);
  });

  it("S4c-3: a leave closes only the row of that call, room and connection, once", async () => {
    const [call, other] = [await practice(), await practice()];
    const [a, b] = [await seat(call, "caller"), await seat(call, "callee")];
    for (const who of [a, b]) await send("participant_joined", call, who);
    // An old room generation, another connection, another call: none of them is this row.
    await send("participant_left", { callId: call.callId, sid: "RM_old" }, a);
    await send("participant_left", call, { ...a, participant: `PA_${randomUUID()}` });
    await send("participant_left", { callId: other.callId, sid: call.sid }, a);
    expect(await rows(call)).toEqual([open(a, call), open(b, call)]);
    await send("participant_left", call, a);
    const [closed, still] = await rows(call);
    expect(closed).toEqual({ ...open(a, call), left_at: expect.any(Date), left_source: "event" });
    expect(still).toEqual(open(b, call));
    await send("participant_left", call, a);
    expect((await rows(call))[0]).toEqual(closed);
    expect(removed).toEqual([]);
  });

  it("S4c-3: a join after the call ended is denied and writes no row; a leave before its join closes nothing", async () => {
    const call = await practice();
    const a = await seat(call, "caller");
    await send("participant_left", call, a);
    await send("participant_joined", call, a);
    expect(await rows(call)).toEqual([open(a, call)]);
    await endedAnHourAgo(call);
    await send("participant_joined", call, await seat(call, "callee"));
    expect(await rows(call)).toEqual([open(a, call)]);
  });

  it("S4c-3: a row still open 60 s after the call's end becomes unknown, and nothing else changes", async () => {
    const [lost, fresh, running, told] = [await practice(), await practice(), await practice(), await practice()];
    for (const call of [lost, fresh, running, told]) await send("participant_joined", call, await seat(call, "caller"));
    await send("participant_left", told, await seat(told, "caller", (await rows(told))[0]!.participant_sid as string));
    for (const call of [lost, told]) { await endedAnHourAgo(call); await joinedEarlier(call); }
    await sql(`UPDATE calls SET state = 'ended', end_kind = 'hangup', accept_session_digest = NULL,
      ended_at = clock_timestamp() WHERE id = $1`, [fresh.callId]);
    const before = [await rows(fresh), await rows(running), await rows(told)];
    await closeUnknownAttendance(suite.pool);
    expect(await rows(lost)).toEqual([expect.objectContaining({ left_at: await endOf(lost), left_source: "unknown" })]);
    expect([await rows(fresh), await rows(running), await rows(told)]).toEqual(before);
  });

  it("S4c-3: the maintenance pass closes such a row", async () => {
    const call = await practice();
    await send("participant_joined", call, await seat(call, "caller"));
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    const maintained = buildApp({ ...options(), maintenance: true });
    try {
      await maintained.ready();
      await expect.poll(async () => (await rows(call))[0]!.left_source, { timeout: 10_000 }).toBe("unknown");
    } finally {
      await maintained.close();
    }
  });

  it("S4c-4: a call between friends writes no row", async () => {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    const event = joinedEvent(world, `PA_${randomUUID()}`);
    expect((await postSigned(app.webhookAddress()!.port, event)).status).toBe(204);
    await send("participant_left", { callId: world.id, sid: world.sid }, { identity: world.identity.callee, participant: event.participant.sid });
    expect((await sql("SELECT state, work FROM livekit_inbox WHERE event_id = $1", [event.id]))[0]).toEqual({ state: "done", work: "check" });
    expect(await sql("SELECT 1 FROM call_attendance WHERE call_id = $1", [world.id])).toEqual([]);
  });

  it("S4c-5: a leave completes while another session holds the call row, and never goes to the inbox", async () => {
    const call = await practice();
    const a = await seat(call, "caller");
    await send("participant_joined", call, a);
    const stored = (await sql("SELECT count(*) FROM livekit_inbox"))[0];
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]);
      await send("participant_left", call, a);
      expect((await rows(call))[0]!.left_source).toBe("event");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect((await sql("SELECT count(*) FROM livekit_inbox"))[0]).toEqual(stored);
  });

  // Runs while another session holds what `statement` locks.
  async function holding<T>(statement: string, args: unknown[], run: () => Promise<T>): Promise<T> {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(statement, args);
      return await run();
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }
  const logged = () => lines.map((line) => JSON.parse(line) as object);
  // The join is answered, allowed, well before the slow record's 3 s, with one log line and no row (F-T-041-961).
  async function joinsWithoutRecord(call: Practice, who: Seat) {
    const started = performance.now();
    const event = await send("participant_joined", call, who);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(await verdict(event)).toEqual({ work: "check", state: "done" });
    expect(logged()).toEqual([{ error: "attendance_unwritten" }]);
  }

  it.each([
    ["the account row", (who: Seat): [string, unknown[]] => ["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [who.account]]],
    ["the attendance table", (): [string, unknown[]] => ["LOCK TABLE call_attendance IN SHARE MODE", []]],
  ])("S4c-7: an allowed person stays when the record would have to wait for %s", async (_what, lock) => {
    const call = await practice();
    const who = await seat(call, "callee");
    await holding(...lock(who), () => joinsWithoutRecord(call, who));
    expect(await rows(call)).toEqual([]);
  });

  it("S4c-7: an allowed person stays when the record is slow", async () => {
    const call = await practice();
    const who = await seat(call, "callee");
    await sql("CREATE FUNCTION slow_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NEW; END $$");
    await sql("CREATE TRIGGER slow_record BEFORE INSERT ON call_attendance FOR EACH ROW EXECUTE FUNCTION slow_record()");
    try {
      await joinsWithoutRecord(call, who);
    } finally {
      await sql("DROP TRIGGER slow_record ON call_attendance");
    }
    expect(await rows(call)).toEqual([]);
  });

  it("S4c-7: the decision has its own limits again after the record, written or not", async () => {
    const call = await practice();
    const client = await suite.pool.connect();
    const limits = async () => (await client.query(
      "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement")).rows[0] as object;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = 4321");
      await client.query("SET LOCAL statement_timeout = 6543");
      const before = await limits();
      for (const [participantSid, written] of [["PA_fine", true], ["PA_has space", false]] as const) {
        expect(await openAttendance(client, { callId: call.callId, accountId: call.caller, roomSid: call.sid, participantSid })).toBe(written);
        expect(await limits()).toEqual(before);
      }
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  // The pool that the join check, the maintenance pass and every leave share has 3 connections by default.
  it("S4c-7: leaves that wait do not cost a friend's join its check", async () => {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    const small = createAppPool(suite.config.DATABASE_URL, 3);
    const own = buildApp({ ...options(), pools: { foreground: suite.pool, delivery: suite.pool, preAuth: suite.pool, maintenance: small } });
    try {
      await own.ready();
      const { port } = own.webhookAddress()!;
      const statuses = await holding("LOCK TABLE call_attendance IN SHARE MODE", [], async () => {
        const leaves = Array.from({ length: 6 }, () => postSigned(port, { id: `EV_${randomUUID()}`, event: "participant_left",
          createdAt: Math.floor(Date.now() / 1000), room: { name: newOpaqueId("call"), sid: "RM_x" },
          participant: { identity: "cp_x", sid: "PA_x" } }));
        await new Promise((resolve) => setTimeout(resolve, 100));
        const join = await postSigned(port, joinedEvent(world, `PA_${randomUUID()}`));
        return [join, ...await Promise.all(leaves)].map((reply) => reply.status);
      });
      expect(statuses).toEqual(Array(7).fill(204));
    } finally {
      await own.close();
      await small.end();
    }
  });

  it("S4c-7: rows close although an earlier step of the maintenance pass keeps failing", async () => {
    const call = await practice();
    await send("participant_joined", call, await seat(call, "caller"));
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    await sql("ALTER TABLE reports RENAME TO reports_away");
    const maintained = buildApp({ ...options(), maintenance: true });
    try {
      await maintained.ready();
      await expect.poll(async () => (await rows(call))[0]!.left_source, { timeout: 10_000 }).toBe("unknown");
    } finally {
      await maintained.close();
      await sql("ALTER TABLE reports_away RENAME TO reports");
    }
  });

  // Another session holds the call row until only `left` ms of the join's own time remain; then the record's turn comes.
  async function joinsLate(left: number, call: Practice, who: Seat) {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]);
      const sent = send("participant_joined", call, who);
      await new Promise((resolve) => setTimeout(resolve, suite.config.JOIN_CHECK_LOCK_WAIT_MS - left));
      await holder.query("ROLLBACK");
      return await sent;
    } finally {
      holder.release();
    }
  }
  const tableLock = "LOCK TABLE call_attendance IN SHARE MODE";
  async function slowly(run: () => Promise<void>) {
    await sql("CREATE OR REPLACE FUNCTION slow_late() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(3); RETURN NEW; END $$");
    await sql("CREATE TRIGGER slow_late BEFORE INSERT ON call_attendance FOR EACH ROW EXECUTE FUNCTION slow_late()");
    try {
      await run();
    } finally {
      await sql("DROP TRIGGER slow_late ON call_attendance");
    }
  }
  const records: Record<string, (run: () => Promise<void>) => Promise<void>> = {
    "a locked table": (run) => holding(tableLock, [], run),
    "a slow record": slowly,
    "a free table": (run) => run(),
  };

  // 900 ms with a free table: only here would a write that was tried leave its row (F-T-041-921).
  it.each([[200, "a locked table"], [400, "a slow record"], [900, "a locked table"], [600, "a free table"], [900, "a free table"]] as const)(
    "S4c-8: a join with %i ms left and %s skips the record: the person stays, one log line, no row", async (left, table) => {
      const call = await practice();
      const who = await seat(call, "callee");
      await records[table]!(async () => expect(await verdict(await joinsLate(left, call, who))).toEqual({ work: "check", state: "done" }));
      expect(logged()).toEqual([{ error: "attendance_unwritten" }]);
      expect(removed).toEqual([]);
      expect(await rows(call)).toEqual([]);
    });

  it("S4c-8: a join with plenty of time left still writes its row", async () => {
    const call = await practice();
    const who = await seat(call, "callee");
    expect(await verdict(await joinsLate(2_000, call, who))).toEqual({ work: "check", state: "done" });
    expect(logged()).toEqual([]);
    expect(await rows(call)).toEqual([open(who, call)]);
  });

  // A wait for the table must end by the lock limit (55P03), not only by the longer statement limit (57014).
  it("S4c-8: the record, the leave and the closing pass give up a locked table by the lock limit", async () => {
    const call = await practice();
    const connection = { callId: call.callId, roomSid: call.sid, participantSid: "PA_x" };
    const refused: unknown[] = [];
    await holding(tableLock, [], async () => {
      const client = await suite.pool.connect();
      const watched = { query: (text: string, values?: unknown[]) => client.query(text, values)
        .catch((error: { code?: string }) => { refused.push(error.code); throw error; }) } as unknown as PoolClient;
      try {
        await client.query("BEGIN");
        expect(await openAttendance(watched, { ...connection, accountId: call.caller })).toBe(false);
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
      await expect(closeAttendance(suite.pool, connection)).rejects.toMatchObject({ code: "55P03" });
      await expect(closeUnknownAttendance(suite.pool)).rejects.toMatchObject({ code: "55P03" });
    });
    expect(refused).toEqual(["55P03"]);
  });

  // The next maintenance pass starts only when this one is over, and the closing pass is its last step: while that waits, every
  // step of the next pass waits too. Friends' rings do not, they have their own timer (F-T-041-1681).
  it("S4c-8: a locked attendance table does not delay the next maintenance pass", async () => {
    const maintained = buildApp({ ...options(), maintenance: true });
    try {
      await maintained.ready();
      await holding(tableLock, [], async () => {
        // The first pass has reached the locked table by now. If it still waits there, no later pass can delete the report below.
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        const call = await practice();
        await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
          VALUES ('rpt_t041_next_pass', $1, $2, 'profile', 'other', clock_timestamp() - interval '2 days',
            clock_timestamp() - interval '1 day')`, [call.caller, call.callee]);
        await expect.poll(async () => (await sql("SELECT 1 FROM reports WHERE id = 'rpt_t041_next_pass'")).length,
          { timeout: 4_000, interval: 50 }).toBe(0);
      });
    } finally {
      await maintained.close();
    }
  });

  // One statement for a large backlog would not fit into the short limit, and then no pass would ever close anything.
  it("S4c-8: the closing pass takes a large backlog a bounded number of rows at a time", async () => {
    await closeUnknownAttendance(suite.pool);
    const call = await practice();
    await sql(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
      SELECT $1, $2, $3, 'PA_many_' || n, clock_timestamp() - interval '100 minutes' FROM generate_series(1, 250) n`,
    [call.callId, call.caller, call.sid]);
    await endedAnHourAgo(call);
    const stillOpen = async () => (await sql(
      "SELECT count(*)::int AS n FROM call_attendance WHERE call_id = $1 AND left_at IS NULL", [call.callId]))[0]!.n as number;
    await closeUnknownAttendance(suite.pool);
    expect(await stillOpen()).toBe(50);
    await closeUnknownAttendance(suite.pool);
    expect(await stillOpen()).toBe(0);
  });

  it("the closing pass leaves a row that somebody holds and closes the others (F-T-041-922)", async () => {
    const call = await practice();
    await sql(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
      SELECT $1, $2, $3, 'PA_held_' || n, clock_timestamp() - interval '100 minutes' FROM generate_series(1, 3) n`,
    [call.callId, call.caller, call.sid]);
    await endedAnHourAgo(call);
    const open = async () => (await sql(`SELECT participant_sid FROM call_attendance WHERE call_id = $1 AND left_at IS NULL
      ORDER BY 1`, [call.callId])).map((row) => row.participant_sid as string);
    await holding("SELECT 1 FROM call_attendance WHERE participant_sid = 'PA_held_2' FOR UPDATE", [], async () => {
      await closeUnknownAttendance(suite.pool);
      expect(await open()).toEqual(["PA_held_2"]);
    });
    await closeUnknownAttendance(suite.pool);
    expect(await open()).toEqual([]);
  });

  it("S4c-8: a leave that holds its row while the closing pass runs is not overwritten", async () => {
    const call = await practice();
    await send("participant_joined", call, await seat(call, "caller"));
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("UPDATE call_attendance SET left_at = clock_timestamp(), left_source = 'event' WHERE call_id = $1", [call.callId]);
      const pass = closeUnknownAttendance(suite.pool);
      await new Promise((resolve) => setTimeout(resolve, 80));
      await holder.query("COMMIT");
      await pass;
    } finally {
      holder.release();
    }
    expect((await rows(call))[0]!.left_source).toBe("event");
  });

  // LiveKit sends one room's events in order and retries a 503 for about 15 s, which would hold the joins behind it.
  it("S4c-5: a leave that cannot be written is still answered 204, with one fixed code", async () => {
    const logged: string[] = [];
    const down = { connect: async () => { throw new Error("no database"); } } as unknown as Pool;
    const listener = buildWebhookApp({ pool: down, config: suite.config, log: (line) => logged.push(line) });
    try {
      await listener.listen({ host: "127.0.0.1", port: 0 });
      const { port } = listener.server.address() as { port: number };
      const left = { id: `EV_${randomUUID()}`, event: "participant_left", createdAt: Math.floor(Date.now() / 1000),
        room: { name: "call_x", sid: "RM_x" }, participant: { identity: "cp_x", sid: "PA_x" } };
      expect((await postSigned(port, left)).status).toBe(204);
      expect(logged.map((line) => JSON.parse(line) as object)).toEqual([{ error: "attendance_unwritten" }]);
      expect((await postSigned(port, { ...left, participant: undefined })).status).toBe(204);
      expect(logged).toHaveLength(1);
    } finally {
      await listener.close();
    }
  });
});
