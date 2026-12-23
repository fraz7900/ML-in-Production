// T-041 S4c (design t041-s4-rooms.md, sections 3 and 8): who was in a practice call, and for how long. An allowed join opens
// a row, LiveKit's leave closes it, and a row left open ends as "unknown". A call between friends writes no row.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "./app.js";
import { createWorld, joinedEvent, postSigned } from "./join-fixtures.js";
import { closeUnknownAttendance, openAttendance } from "./rooms/attendance.js";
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


  // ---- fresh review, round 2 ----
  const note = (...values: unknown[]) => console.log("NOTE", JSON.stringify(values));
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const joinOf = (call: Practice, who: Seat) => ({ id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
    room: { name: call.callId, sid: call.sid }, participant: { identity: who.identity, sid: who.participant } });

  // An app whose LiveKit lists the given person until somebody removes them.
  async function listing(identity: string, sid: string, extra: object = {}) {
    let there = true;
    const gone: string[] = [];
    const own = buildApp({ ...options(), ...extra, media: { ...stub.media,
      participants: async () => (there ? [{ identity, sid }] : []) as never,
      remove: async (_room: string, who: string) => { there = false; gone.push(who); } } });
    await own.ready();
    return { own, gone, port: own.webhookAddress()!.port };
  }
  type Statement = [string, unknown[]];
  // Another session that holds what the statements lock, until `release`.
  async function hold(...statements: Statement[]) {
    const holder = await suite.pool.connect();
    await holder.query("BEGIN");
    for (const [text, args] of statements) await holder.query(text, args);
    return async () => { await holder.query("ROLLBACK"); holder.release(); };
  }
  const slowRecord = async (ms: number) => {
    await sql(`CREATE OR REPLACE FUNCTION slow_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(${ms / 1000}); RETURN NEW; END $$`);
    await sql("CREATE TRIGGER slow_record BEFORE INSERT ON call_attendance FOR EACH ROW EXECUTE FUNCTION slow_record()");
    return async () => { await sql("DROP TRIGGER slow_record ON call_attendance"); };
  };
  const waits: Record<string, (who: Seat) => Promise<() => Promise<void>>> = {
    free: async () => async () => undefined,
    lock: (who) => hold(["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [who.account]]),
    slow: () => slowRecord(3_000),
  };

  // The call row is held by another session until `left` ms of the join's own budget remain; then the record has to wait.
  async function lateJoin(budget: number, left: number, wait: string) {
    const call = await practice();
    const who = await seat(call, "callee");
    const { own, gone, port } = await listing(who.identity, who.participant, { config: { ...options().config, JOIN_CHECK_LOCK_WAIT_MS: budget } });
    const free = await waits[wait]!(who);
    const release = await hold(["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]]);
    lines.length = 0;
    try {
      const reply = postSigned(port, joinOf(call, who));
      await sleep(budget - left);
      await release();
      const { status } = await reply;
      return { left, wait, status, removed: gone.length, rows: (await rows(call)).length, lines: lines.map((line) => (JSON.parse(line) as { error: string }).error) };
    } finally {
      await free();
      await own.close();
    }
  }

  it.each([["lock", 200], ["slow", 400]] as const)("941: an allowed join with the default budget, %s record, %i ms left: the person stays", async (wait, left) => {
    const control = await lateJoin(5_000, left, "free");
    const result = await lateJoin(5_000, left, wait);
    note("941", { control, result });
    expect({ status: control.status, removed: control.removed }).toEqual({ status: 204, removed: 0 });
    expect({ status: result.status, removed: result.removed }).toEqual({ status: 204, removed: 0 });
  });

  it("941 matrix: how much time must be left", async () => {
    for (const wait of ["free", "lock", "slow"]) {
      for (const left of [30, 100, 200, 300, 400, 500, 600, 800, 1_000, 1_200]) note("matrix", await lateJoin(1_500, left, wait));
    }
  });

  // Leaves of many rooms at once (LiveKit has one queue per room, so they arrive together), then one friend's join.
  async function crowd(count: number, wait: "lock" | "none", gap: number) {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    const event = joinedEvent(world, `PA_${randomUUID()}`);
    const small = createAppPool(suite.config.DATABASE_URL, 3);
    const { own, gone, port } = await listing(world.identity.callee, event.participant.sid,
      { pool: undefined, pools: { foreground: suite.pool, delivery: suite.pool, preAuth: suite.pool, maintenance: small } });
    const release = wait === "lock" ? await hold(["LOCK TABLE call_attendance IN SHARE MODE", []]) : async () => undefined;
    try {
      const started = performance.now();
      const leaves = Array.from({ length: count }, () => postSigned(port, { id: `EV_${randomUUID()}`, event: "participant_left",
        createdAt: Math.floor(Date.now() / 1000), room: { name: newOpaqueId("call"), sid: "RM_x" }, participant: { identity: "cp_x", sid: "PA_x" } }));
      await sleep(gap);
      const { status } = await postSigned(port, event);
      const joinMs = Math.round(performance.now() - started);
      await Promise.all(leaves);
      const count2 = lines.map((line) => (JSON.parse(line) as { error: string }).error).filter((code) => code !== "attendance_unwritten");
      return { count, gap, wait, status, removed: gone.length, joinMs, allMs: Math.round(performance.now() - started), otherLines: count2 };
    } finally {
      await release();
      await own.close();
      await small.end();
    }
  }
  it.each([[40, 100], [70, 100], [70, 40], [70, 20], [70, 0]])("942: %i leaves that wait, join %i ms later, do not cost a friend's join its check", async (count, gap) => {
    const control = await crowd(count, "none", gap);
    lines.length = 0;
    const result = await crowd(count, "lock", gap);
    note("942", control, result);
    expect({ status: control.status, removed: control.removed }).toEqual({ status: 204, removed: 0 });
    expect({ status: result.status, removed: result.removed }).toEqual({ status: 204, removed: 0 });
  });

  // The closing pass has no short limit: the whole maintenance pass waits with it.
  it.each([["free", 0], ["locked", 1]] as const)("943: a ring that runs out is ended soon, attendance table %s", async (_name, locked) => {
    const maintained = buildApp({ ...options(), maintenance: true });
    await maintained.ready();
    const release = locked ? await hold(["LOCK TABLE call_attendance IN SHARE MODE", []]) : async () => undefined;
    try {
      await sleep(1_500);
      const world = await createWorld(suite.pool);
      await sql(`UPDATE calls SET state = 'ringing', accepted_at = NULL, created_at = clock_timestamp() - interval '2 minutes',
        ring_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [world.id]);
      const started = performance.now();
      await expect.poll(async () => (await sql("SELECT state FROM calls WHERE id = $1", [world.id]))[0]!.state, { timeout: 20_000, interval: 50 }).not.toBe("ringing");
      const ms = Math.round(performance.now() - started);
      note("943", { locked, ms, lines });
      expect(ms).toBeLessThan(3_000);
    } finally {
      await release();
      await maintained.close();
    }
  });

  it("944 probe: the closing pass with 30,000 ended calls and 60,000 rows, and with 2,000 open rows to close", async () => {
    const [x, y] = [await account(), await account()];
    await sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      SELECT 'treq_' || lpad(n::text, 22, '0'), 'practice', $1, $2, 'en', 'practice_together', 'accepted', gen_random_uuid()::text,
        now() - interval '3 hours', now() - interval '3 hours' + interval '5 minutes', now() - interval '3 hours' + interval '1 minute'
      FROM generate_series(1, 30000) n`, [x, y]);
    await sql(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, ended_at, end_kind)
      SELECT 'call_' || lpad(n::text, 22, '0'), 'practice', 'treq_' || lpad(n::text, 22, '0'), $1, $2, 'ended', now() - interval '3 hours',
        now() - interval '3 hours', now() - interval '150 minutes', now() - interval '160 minutes', 'hangup'
      FROM generate_series(1, 30000) n`, [x, y]);
    await sql(`INSERT INTO call_attendance SELECT 'call_' || lpad(n::text, 22, '0'), CASE s WHEN 1 THEN $1 ELSE $2 END, 'RM_' || n, 'PA_' || n || '_' || s,
        now() - interval '3 hours', CASE WHEN n > 1000 THEN now() - interval '161 minutes' END, CASE WHEN n > 1000 THEN 'event' END
      FROM generate_series(1, 30000) n, generate_series(1, 2) s`, [x, y]);
    const pass = async () => { const at = performance.now(); await closeUnknownAttendance(suite.pool); return Math.round(performance.now() - at); };
    const first = await pass();
    const idle = [await pass(), await pass()];
    await sql("ANALYZE calls"); await sql("ANALYZE call_attendance");
    note("944", { first, idle, analyzed: [await pass(), await pass()], open: await sql("SELECT count(*)::int AS n FROM call_attendance WHERE left_at IS NULL AND call_id LIKE 'call_000%'") });
  });
});
