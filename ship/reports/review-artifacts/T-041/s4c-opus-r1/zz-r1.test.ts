// T-041 S4c (design t041-s4-rooms.md, sections 3 and 8): who was in a practice call, and for how long. An allowed join opens
// a row, LiveKit's leave closes it, and a row left open ends as "unknown". A call between friends writes no row.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { createWorld, joinedEvent, postSigned } from "./join-fixtures.js";
import { closeUnknownAttendance } from "./rooms/attendance.js";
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


  // ---- fresh review, round 1 ----
  const note = (...values: unknown[]) => console.log("NOTE", JSON.stringify(values));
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
  async function holding<T>(statements: Array<[string, unknown[]]>, run: () => Promise<T>): Promise<T> {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      for (const [text, args] of statements) await holder.query(text, args);
      return await run();
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  // F-T-041-901. Only the attendance INSERT waits here: every read of the decision passes these locks.
  it.each([
    ["the account row, as DELETE FROM accounts or SELECT ... FOR UPDATE takes it", (who: Seat): [string, unknown[]] => ["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [who.account]]],
    ["the attendance table, as CREATE INDEX takes it", (): [string, unknown[]] => ["LOCK TABLE call_attendance IN SHARE MODE", []]],
  ])("901: an allowed person stays when the record has to wait for %s", async (_what, lock) => {
    const call = await practice();
    const who = await seat(call, "callee");
    const { own, gone, port } = await listing(who.identity, who.participant);
    try {
      const started = performance.now();
      const event = joinOf(call, who);
      const reply = await holding([lock(who)], () => postSigned(port, event));
      note("901", { status: reply.status, ms: Math.round(performance.now() - started), removed: gone.length, inbox: await verdict(event.id), lines });
      expect({ status: reply.status, removed: gone }).toEqual({ status: 204, removed: [] });
    } finally {
      await own.close();
    }
  });

  it("901 control: the same lock does not touch the join of a friend call", async () => {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    const event = joinedEvent(world, `PA_${randomUUID()}`);
    const { own, gone, port } = await listing(world.identity.callee, event.participant.sid);
    try {
      const reply = await holding([["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [world.callee]], ["LOCK TABLE call_attendance IN SHARE MODE", []]],
        () => postSigned(port, event));
      expect({ status: reply.status, removed: gone }).toEqual({ status: 204, removed: [] });
    } finally {
      await own.close();
    }
  });

  it("902 probe: a deadlock with another writer leaves the join allowed", async () => {
    const call = await practice();
    const who = await seat(call, "callee");
    const { own, gone, port } = await listing(who.identity, who.participant);
    const other = await suite.pool.connect();
    try {
      await other.query("BEGIN");
      await other.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [who.account]);
      const event = joinOf(call, who);
      const reply = postSigned(port, event);
      await expect.poll(async () => (await sql(`SELECT 1 FROM pg_stat_activity WHERE application_name = current_setting('application_name')
        AND wait_event_type = 'Lock' AND query LIKE 'INSERT INTO call_attendance%'`)).length, { timeout: 4_000, interval: 10 }).toBe(1);
      const cycle = await other.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.callId]).then(() => "got it", (error: { code?: string }) => error.code);
      await other.query("ROLLBACK");
      const { status } = await reply;
      note("902", { cycle, status, removed: gone.length, rows: (await rows(call)).length, lines });
      expect({ status, removed: gone }).toEqual({ status: 204, removed: [] });
    } finally {
      other.release();
      await own.close();
    }
  });

  it("903 probe: a COMMIT that fails after the row leaves no row", async () => {
    const call = await practice();
    const who = await seat(call, "callee");
    const { own, gone, port } = await listing(who.identity, who.participant);
    await sql("CREATE FUNCTION no_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no commit'; END $$");
    await sql(`CREATE CONSTRAINT TRIGGER no_commit AFTER INSERT ON call_attendance DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION no_commit()`);
    try {
      const reply = await postSigned(port, joinOf(call, who));
      note("903", { status: reply.status, removed: gone.length, rows: (await rows(call)).length, lines });
      expect(await rows(call)).toEqual([]);
    } finally {
      await sql("DROP TRIGGER no_commit ON call_attendance");
      await own.close();
    }
    const deferred = await sql(`SELECT conname FROM pg_constraint WHERE conrelid = 'call_attendance'::regclass AND condeferrable`);
    expect(deferred).toEqual([]);
  });

  // The pool that the join check, the maintenance pass and now every leave share has 3 connections by default.
  it("904: leaves of friend calls that wait do not cost a friend's join its check", async () => {
    const world = await createWorld(suite.pool);
    stub.rooms.set(world.id, { nonce: world.nonce, sid: world.sid });
    const event = joinedEvent(world, `PA_${randomUUID()}`);
    const { Pool: PgPool } = await import("pg");
    const { createAppPool } = await import("./app.js");
    void PgPool;
    const small = createAppPool(suite.config.DATABASE_URL, 3);
    const { own, gone, port } = await listing(world.identity.callee, event.participant.sid,
      { pool: undefined, pools: { foreground: suite.pool, delivery: suite.pool, preAuth: suite.pool, maintenance: small } });
    try {
      const started = performance.now();
      const result = await holding([["LOCK TABLE call_attendance IN SHARE MODE", []]], async () => {
        const leaves = Array.from({ length: 6 }, () => postSigned(port, { id: `EV_${randomUUID()}`, event: "participant_left",
          createdAt: Math.floor(Date.now() / 1000), room: { name: newOpaqueId("call"), sid: "RM_x" }, participant: { identity: "cp_x", sid: "PA_x" } })
          .then((reply) => [reply.status, Math.round(performance.now() - started)]));
        await new Promise((resolve) => setTimeout(resolve, 100));
        const join = await postSigned(port, event);
        return { join: join.status, joinMs: Math.round(performance.now() - started), leaves: await Promise.all(leaves) };
      });
      note("904", result, { removed: gone.length }, lines);
      expect({ status: result.join, removed: gone }).toEqual({ status: 204, removed: [] });
    } finally {
      await own.close();
      await small.end();
    }
  });

  // One earlier step that fails every second keeps the last step from ever running.
  it("905: rows close although an earlier step of the pass keeps failing", async () => {
    const call = await practice();
    await send("participant_joined", call, await seat(call, "caller"));
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    lines.length = 0;
    await sql("ALTER TABLE reports RENAME TO reports_away");
    const maintained = buildApp({ ...options(), maintenance: true });
    try {
      await maintained.ready();
      await new Promise((resolve) => setTimeout(resolve, 4_500));
      const during = (await rows(call))[0]!.left_source;
      note("905", { during, lines });
      await sql("ALTER TABLE reports_away RENAME TO reports");
      await expect.poll(async () => (await rows(call))[0]!.left_source, { timeout: 8_000 }).toBe("unknown");
      expect((await rows(call))[0]!.left_at).toEqual(await endOf(call));
      expect(during).toBe("unknown");
    } finally {
      await maintained.close();
    }
  }, 40_000);

  it("906 probe: leave against the closing pass, both orders: one writer wins and the times stay in order", async () => {
    const call = await practice();
    const who = await seat(call, "caller");
    await send("participant_joined", call, who);
    await endedAnHourAgo(call);
    await joinedEarlier(call);
    const pass = await suite.pool.connect();
    try {
      await pass.query("BEGIN");
      await closeUnknownAttendance(pass);
      const leave = send("participant_left", call, who);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await pass.query("COMMIT");
      await leave;
    } finally {
      pass.release();
    }
    const [row] = await rows(call);
    expect(row).toMatchObject({ left_source: "unknown", left_at: await endOf(call) });
    await closeUnknownAttendance(suite.pool);
    expect((await rows(call))[0]).toEqual(row);
  });

  it("907 probe: plans with 4,000 calls and 8,000 rows, most of them closed", async () => {
    const [x, y] = [await account(), await account()];
    await sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      SELECT 'treq_' || lpad(n::text, 22, '0'), 'practice', $1, $2, 'en', 'practice_together', 'accepted', gen_random_uuid()::text,
        now() - interval '3 hours', now() - interval '3 hours' + interval '5 minutes', now() - interval '3 hours' + interval '1 minute'
      FROM generate_series(1, 4000) n`, [x, y]);
    await sql(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, ended_at, end_kind)
      SELECT 'call_' || lpad(n::text, 22, '0'), 'practice', 'treq_' || lpad(n::text, 22, '0'), $1, $2, 'ended', now() - interval '3 hours',
        now() - interval '3 hours', now() - interval '150 minutes', now() - interval '160 minutes', 'hangup'
      FROM generate_series(1, 4000) n`, [x, y]);
    await sql(`INSERT INTO call_attendance SELECT 'call_' || lpad(n::text, 22, '0'), CASE s WHEN 1 THEN $1 ELSE $2 END, 'RM_' || n, 'PA_' || n || '_' || s,
        now() - interval '3 hours', CASE WHEN n > 20 THEN now() - interval '161 minutes' END, CASE WHEN n > 20 THEN 'event' END
      FROM generate_series(1, 4000) n, generate_series(1, 2) s`, [x, y]);
    const explain = async (when: string) => {
      const leave = await sql(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) UPDATE call_attendance a SET left_source = 'event',
        left_at = GREATEST(a.joined_at, LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity'))) FROM calls c
        WHERE c.id = a.call_id AND a.call_id = 'call_none' AND a.room_sid = 'RM_x' AND a.participant_sid = 'PA_x' AND a.left_at IS NULL`);
      const text = (result: object[]) => result.map((entry) => Object.values(entry)[0]).join("\n");
      console.log(`PLAN leave ${when}\n${text(leave)}`);
      const client = await suite.pool.connect();
      try {
        await client.query("BEGIN");
        const pass = await client.query(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) UPDATE call_attendance a SET left_source = 'unknown', left_at = GREATEST(a.joined_at, c.ended_at)
          FROM calls c WHERE c.id = a.call_id AND a.left_at IS NULL AND c.ended_at < clock_timestamp() - 60 * interval '1 second'`);
        console.log(`PLAN pass ${when}\n${text(pass.rows)}`);
        await client.query("ROLLBACK");
      } finally { client.release(); }
    };
    await explain("before ANALYZE");
    await sql("ANALYZE calls");
    await sql("ANALYZE call_attendance");
    await explain("after ANALYZE");
    const started = performance.now();
    await closeUnknownAttendance(suite.pool);
    note("907", { firstPassMs: Math.round(performance.now() - started), open: (await sql("SELECT count(*)::int AS n FROM call_attendance WHERE left_at IS NULL AND call_id LIKE 'call_000%'"))[0] });
  });

  // A friend's leave and a refused seat in the real app, end to end: what is logged and what is written.
  it("908 probe: refused twice in two rooms of one call, and the same person again", async () => {
    const call = await practice();
    await sql("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
    try {
      const who = await seat(call, "callee");
      await send("participant_joined", call, who);
      await send("participant_joined", call, who);
      const again = await seat(call, "callee");
      await send("participant_joined", call, again);
      const refused = lines.map((line) => JSON.parse(line) as { error: string }).filter((line) => line.error === "join_refused");
      note("908", refused);
      expect(refused).toHaveLength(2);
      expect(await rows(call)).toEqual([]);
    } finally {
      await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    }
  });
});
