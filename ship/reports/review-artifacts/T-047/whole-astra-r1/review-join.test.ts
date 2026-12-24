import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, joinedEvent, postSigned, waitForPausedDenial, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached, joinChecker, processInboxEvent, retryInbox, type JoinControls } from "./rooms/join-check.js";
import type { Media } from "./rooms/media.js";
import { judgedRounds, watchStandstill } from "./judged-rounds.js";
import { recordingPool } from "./recording-pool.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1d-ii (design 1 fail-closed path, 4.2 removal items, 4.5 retry): a denied participant is removed with a
// procedure bound to room and participant SIDs. LiveKit is simulated; its behaviour is the real v1.14.1 contract
// (T-019.1a): an absent room lists no participants, and a RemoveParticipant reply proves nothing.

interface Member { room: string; identity: string; sid: string }

describe.skipIf(skipDbTests)("join removal (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let members: Member[];
  let roomList: Array<{ name: string; sid: string; metadata: string }>;
  let removeCalls: string[];
  let listFails: boolean;
  let roomsFailOnce: boolean;
  let removeMode: "works" | "lost_reply" | "no_effect";
  let removals: Array<{ path: string; room: string; identity: string }>;
  let warned: number;
  const dead = new Pool({ connectionString: "postgresql://nobody@127.0.0.1:1/none", connectionTimeoutMillis: 300 }); // pragma: allowlist secret
  dead.on("error", () => undefined);
  const controls: JoinControls = { onRemoval: (entry) => removals.push(entry) };
  const unused = async () => { throw new Error("unused"); };

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await drainDetached(db); });
  afterAll(async () => { await dead.end(); await db?.close(); }, 15_000);
  beforeEach(() => {
    members = []; roomList = []; removeCalls = []; removals = []; warned = 0;
    listFails = false; roomsFailOnce = false; removeMode = "works";
  });

  const media = (): Media => ({
    probe: unused, open: unused, occupied: unused,
    rooms: async (names) => {
      if (roomsFailOnce) { roomsFailOnce = false; throw new Error("LiveKit unreachable"); }
      return roomList.filter((room) => names.includes(room.name));
    },
    participants: async (room) => {
      if (listFails) throw new Error("LiveKit unreachable");
      return members.filter((member) => member.room === room);
    },
    remove: async (room, identity) => {
      removeCalls.push(identity);
      if (removeMode !== "no_effect") members = members.filter((member) => !(member.room === room && member.identity === identity));
      if (removeMode === "lost_reply") throw new Error("reply lost");
    },
    close: async () => { throw new Error("LiveKit unreachable"); },
  });
  const services = (over: Partial<Services> = {}): Services => ({
    pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media: media(),
    warnRoomCleanup: () => { warned += 1; }, ...over,
  });
  const sql = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  const row = async (id: string) => (await sql("SELECT * FROM livekit_inbox WHERE event_id = $1", [id])).rows[0];

  // A call whose callee is blocked, so the callee's join is denied, with the callee present in the room.
  async function denied() {
    const w = await createWorld(db.pool);
    await sql("INSERT INTO blocks VALUES ($1,$2)", [w.caller, w.callee]);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    const join = await insertJoin(db.pool, w);
    members = [{ room: w.id, identity: w.identity.callee, sid: join.participantSid }];
    return { w, ...join };
  }

  it("postcommit cleanup cannot hold up a committed denial indefinitely", async () => {
    const w = await createWorld(db.pool, "ended");
    const join = joinedEvent(w, "PA_cleanup");
    const id = join.id;
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    members = [{ room: w.id, identity: w.identity.callee, sid: "PA_cleanup" }];
    // The budget is not under test: a slow machine must not use it up before the denial commits.
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 5_000 };
    // Give a second transaction time to queue for the call row before decision commit.
    await sql(`CREATE FUNCTION pause_deny() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.35); RETURN NEW; END $$`);
    await sql("CREATE TRIGGER pause_deny BEFORE UPDATE OF work ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION pause_deny()");
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    // Hold the participant list until the test has observed the committed removal row.
    let allowList!: () => void;
    const observedPending = new Promise<void>((resolve) => { allowList = resolve; });
    const fake = media();
    const participants = fake.participants;
    fake.participants = async (room) => {
      await observedPending;
      return participants(room);
    };
    const listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config, media: fake }), controls) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const reply = postSigned((listener.server.address() as AddressInfo).port, join).then(r => r.status);
    try {
      await waitForPausedDenial(db.pool);
      await holder.query("SELECT id FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
      expect(await row(id)).toMatchObject({ state: "pending", work: "remove" });
      allowList();
      const result = await Promise.race([reply, new Promise(resolve => setTimeout(() => resolve("waiting"), 1350))]);
      const cleanupLocks = () => holder.query(`SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid)) AND wait_event_type='Lock'
        AND query LIKE 'SELECT id FROM calls%FOR NO KEY UPDATE%'`); // cleanRoom's lockCleanup takes FOR NO KEY UPDATE (D-200); the holder's FOR UPDATE still blocks it
      const locks = await cleanupLocks();
      expect([result, locks.rows[0].blocked, members.length, removeCalls.length])
        .not.toEqual(["waiting", 1, 1, 0]);
      expect(members).toEqual([]);
      // AT-1231b+: observe the response and removal before releasing the lock.
      expect([result, removeCalls.length]).toEqual([204, 1]);
      await expect.poll(async () => {
        await holder.query("SELECT pg_stat_clear_snapshot()");
        return (await cleanupLocks()).rows[0].blocked;
      }).toBe(1);
    } finally {
      allowList();
      await holder.query("ROLLBACK");
      holder.release();
      await reply;
      await listener.close();
      await sql("DROP TRIGGER pause_deny ON livekit_inbox");
    }
  });

  it("AT-late-commit (c): a late allowed COMMIT stands and the webhook removes fail closed", async () => {
    const w = await createWorld(db.pool);
    const event = joinedEvent(w, "PA_commit");
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    members = [{ room: w.id, identity: w.identity.callee, sid: "PA_commit" }];
    await sql("CREATE TABLE commit_latch AS SELECT true");
    await sql(`CREATE FUNCTION hold_decision_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        DELETE FROM commit_latch;
        IF FOUND THEN PERFORM pg_sleep(2.4); END IF;
        RETURN NEW;
      END $$`);
    await sql(`CREATE CONSTRAINT TRIGGER hold_decision_commit AFTER UPDATE ON livekit_inbox
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.state = 'pending' AND OLD.work = 'check')
      EXECUTE FUNCTION hold_decision_commit()`);
    const listener = buildWebhookApp({ pool: db.pool, config: db.config, ...joinChecker(services(), controls) });
    try {
      await listener.listen({ host: "127.0.0.1", port: 0 });
      expect((await postSigned((listener.server.address() as AddressInfo).port, event)).status).toBe(503);
      expect(await row(event.id)).toMatchObject({ state: "done", work: "check" });
      expect((await sql("SELECT * FROM commit_latch")).rows).toEqual([]);
      expect(removals).toEqual([{ path: "fail_closed", room: w.id, identity: w.identity.callee }]);
      expect(members).toEqual([]);
    } finally {
      await listener.close();
      await sql("DROP TRIGGER hold_decision_commit ON livekit_inbox");
    }
  });

  // The one-shot trigger of (c): the decision COMMIT of an ended call is held past Dc while it still holds the row.
  // As its last step it records the row and the cleanup row that the COMMIT is about to publish (R6, state AT COMMIT):
  // the writers queued behind the row (U, postpone, complete) can only run after it, so they cannot have repaired it.
  async function holdNextDecisionCommit() {
    await sql("DROP TABLE IF EXISTS commit_latch");
    await sql("DROP TABLE IF EXISTS commit_probe");
    await sql("CREATE TABLE commit_latch AS SELECT true");
    await sql("CREATE TABLE commit_probe (state text, work text, cleanup int, due int)");
    await sql(`CREATE OR REPLACE FUNCTION hold_decision_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        DELETE FROM commit_latch;
        IF FOUND THEN
          PERFORM pg_sleep(2.4);
          INSERT INTO commit_probe SELECT i.state, i.work, count(c.call_id)::int,
              (count(c.call_id) FILTER (WHERE c.retry_at <= clock_timestamp()))::int
            FROM livekit_inbox i LEFT JOIN room_cleanup c ON c.call_id = i.room_name
            WHERE i.event_id = NEW.event_id GROUP BY i.state, i.work;
        END IF;
        RETURN NEW;
      END $$`);
    await sql("DROP TRIGGER IF EXISTS hold_decision_commit ON livekit_inbox");
    await sql(`CREATE CONSTRAINT TRIGGER hold_decision_commit AFTER UPDATE ON livekit_inbox
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.state = 'pending' AND OLD.work = 'check')
      EXECUTE FUNCTION hold_decision_commit()`);
  }

  it.each([
    ["a: rooms() fails and P5 waits behind a call-lock holder", false],
    ["b: an absent room", true],
  ])("AT-late-commit (%s): the late denial stands and the fail-closed chain waits for its row", async (_name, absent) => {
    const w = await createWorld(db.pool, "ended");
    const event = joinedEvent(w, "PA_late");
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    members = [{ room: w.id, identity: w.identity.callee, sid: "PA_late" }];
    // The decision's probe sees the room; the removal list afterwards fails (a) or finds it gone (b).
    let probed = false;
    const rooms: Media["rooms"] = async (names) => {
      if (probed && !absent) throw new Error("LiveKit unreachable");
      const found = probed ? [] : roomList.filter((room) => names.includes(room.name));
      probed = true;
      return found;
    };
    await holdNextDecisionCommit();
    const holder = await db.pool.connect();
    const unpersisted = vi.fn();
    const listener = buildWebhookApp({ pool: db.pool, config: db.config,
      ...joinChecker(services({ media: { ...media(), rooms }, warnUnpersistedRemoval: unpersisted }), controls) });
    const cleanupRows = async () => (await sql("SELECT 1 FROM room_cleanup WHERE call_id = $1", [w.id])).rowCount;
    try {
      await listener.listen({ host: "127.0.0.1", port: 0 });
      const reply = postSigned((listener.server.address() as AddressInfo).port, event).then((r) => r.status);
      // Wait until the decision is asleep inside its held COMMIT (it then holds the call row), not for a fixed time.
      await expect.poll(async () => (await sql(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
        AND application_name = current_setting('application_name') AND application_name <> ''
        AND query = 'COMMIT' AND wait_event = 'PgSleep'`)).rowCount, { timeout: 5_000, interval: 10 }).toBe(1);
      await holder.query("BEGIN");
      // Queued behind the decision transaction, so the post-commit cleanup (P5) queues behind it too.
      const held = holder.query("SELECT id FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
      expect(await reply).toBe(503);
      await held;
      // R6 at commit, before U, postpone or complete could run: pending/remove with its cleanup row due, also for (b).
      expect((await sql("SELECT * FROM commit_probe")).rows).toEqual([{ state: "pending", work: "remove", cleanup: 1, due: 1 }]);
      expect(await row(event.id)).toMatchObject(absent ? { state: "done" } : { state: "pending", work: "remove" });
      expect(await cleanupRows()).toBe(1);
      await holder.query("ROLLBACK");
      await drainDetached(db);
      expect(await row(event.id)).toMatchObject(absent ? { state: "done" } : { state: "pending", work: "remove" });
      expect(await cleanupRows()).toBe(1);
      if (!absent) {
        // The fail-closed chain waited for its row (E1, in cap): U was a no-op and postpone counted one attempt. The
        // target was not retained (R10), so no admission alert and no retry entry.
        expect(await row(event.id)).toMatchObject({ attempts: 1, alerted: false });
        expect(unpersisted).not.toHaveBeenCalled();
      }
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      await listener.close();
      await sql("DROP TRIGGER hold_decision_commit ON livekit_inbox");
      await sql("DROP TABLE IF EXISTS commit_latch");
      await sql("DROP TABLE IF EXISTS commit_probe");
    }
  }, 20_000);

  it("removes a denied participant right after the decision commits and completes the item, tagged path join", async () => {
    const { w, id } = await denied();
    expect(await processInboxEvent(services(), id, controls)).toBe("denied");
    expect(members).toEqual([]);
    expect(removeCalls).toEqual([w.identity.callee]);
    expect(await row(id)).toMatchObject({ state: "done", room_name: null, identity: null, participant_sid: null });
    expect(removals).toEqual([{ path: "join", room: w.id, identity: w.identity.callee }]);
  });

  it("never removes an allowed participant", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    const join = await insertJoin(db.pool, w);
    members = [{ room: w.id, identity: w.identity.callee, sid: join.participantSid }];
    expect(await processInboxEvent(services(), join.id, controls)).toBe("allowed");
    expect(removeCalls).toEqual([]);
    expect(members).toHaveLength(1);
  });

  it("4.2 step 1: a room that is absent or has another SID completes the item without listing or removing", async () => {
    for (const rooms of [[], [{ name: "x", sid: "RM_other", metadata: "" }]]) {
      const { w, id } = await denied();
      await processInboxEvent(services(), id, controls); // decides and removes
      const second = await insertJoin(db.pool, w);
      await sql("UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1", [second.id]);
      members = [{ room: w.id, identity: w.identity.callee, sid: second.participantSid }];
      roomList = rooms.map((room) => ({ ...room, name: w.id }));
      removeCalls = [];
      expect(await processInboxEvent(services(), second.id, controls)).toBe("denied");
      expect(removeCalls).toEqual([]);
      expect(await row(second.id)).toMatchObject({ state: "done" });
    }
  });

  it("4.2 step 2: an absent participant or a replacement is never removed; a replacement gets a fresh check keyed by its SID", async () => {
    const { w, id } = await denied();
    members = [{ room: w.id, identity: w.identity.callee, sid: "PA_replacement" }];
    expect(await processInboxEvent(services(), id, controls)).toBe("denied");
    expect(removeCalls).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "done" });
    const fresh = (await sql("SELECT * FROM livekit_inbox WHERE participant_sid = 'PA_replacement'")).rows;
    expect(fresh).toEqual([expect.objectContaining({ kind: "participant_joined", state: "pending", work: "check", room_sid: w.sid,
      identity: w.identity.callee })]);
    // The fresh check runs the same decision and removes the replacement.
    await retryInbox(services(), controls);
    expect(members).toEqual([]);
    expect(await row(fresh[0].event_id)).toMatchObject({ state: "done" });
    expect(removeCalls).toEqual([w.identity.callee]);
  });

  it("a lost RemoveParticipant reply completes on the next list; one that has no effect stops after two removals and backs off", async () => {
    const lost = await denied();
    removeMode = "lost_reply";
    await processInboxEvent(services(), lost.id, controls);
    expect(await row(lost.id)).toMatchObject({ state: "done" });
    removeMode = "no_effect";
    removeCalls = [];
    const stuck = await denied();
    await processInboxEvent(services(), stuck.id, controls);
    expect(removeCalls).toHaveLength(2);
    expect(await row(stuck.id)).toMatchObject({ state: "pending", work: "remove", attempts: 1, identity: stuck.w.identity.callee });
    expect((await sql("SELECT retry_at > clock_timestamp() AS later FROM livekit_inbox WHERE event_id = $1", [stuck.id])).rows[0].later).toBe(true);
  });

  it("a failed list never completes an item and never removes (F-T-019-4)", async () => {
    const { id } = await denied();
    listFails = true;
    await processInboxEvent(services(), id, controls);
    expect(removeCalls).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "pending", work: "remove", attempts: 1 });
  });

  it("raises the fixed-code alert once per item at the configured attempts and no clock settles the record (D-001)", async () => {
    const config = { ...db.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 2 };
    const { id } = await denied();
    listFails = true;
    await processInboxEvent(services({ config }), id, controls);
    expect(warned).toBe(0);
    for (let round = 0; round < 3; round += 1) {
      await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp(), received_at = clock_timestamp() - interval '3 hours' WHERE event_id = $1", [id]);
      await retryInbox(services({ config }), controls);
    }
    expect(warned).toBe(1);
    expect(await row(id)).toMatchObject({ state: "pending", alerted: true, work: "remove" });
    listFails = false;
    await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = $1", [id]);
    await retryInbox(services({ config }), controls);
    expect(await row(id)).toMatchObject({ state: "done" });
    expect(members).toEqual([]);
  });

  it("retries only due pending items and processes a due room_started row (T-019.1e)", async () => {
    const due = await denied();
    const later = await denied();
    listFails = true;
    await processInboxEvent(services(), due.id, controls);
    await processInboxEvent(services(), later.id, controls);
    listFails = false;
    await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = $1", [due.id]);
    await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp() + interval '1 hour' WHERE event_id = $1", [later.id]);
    await sql("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ('EV_rs','room_started',1,'r','s')");
    await retryInbox(services(), controls);
    expect(await row(due.id)).toMatchObject({ state: "done" });
    expect(await row(later.id)).toMatchObject({ state: "pending" });
    expect(await row("EV_rs")).toMatchObject({ state: "done" });
  });

  it("prunes completed rows after 1 h and never prunes pending ones", async () => {
    const insertDone = (id: string, age: string) => sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, state, completed_at)
      VALUES ($1,'participant_joined',1,'done', clock_timestamp() - $2::interval)`, [id, age]);
    await insertDone("EV_old", "2 hours");
    await insertDone("EV_new", "10 minutes");
    await sql(`INSERT INTO livekit_inbox (event_id, kind, work, event_created_at, room_name, room_sid, identity, participant_sid, received_at)
      VALUES ('EV_pending_old','participant_joined','remove',1,'r','s','i','p', clock_timestamp() - interval '9 hours')`);
    await retryInbox(services({ media: { ...media(), rooms: async () => { throw new Error("down"); } } }), controls);
    expect(await row("EV_old")).toBeUndefined();
    expect(await row("EV_new")).toMatchObject({ state: "done" });
    expect(await row("EV_pending_old")).toMatchObject({ state: "pending" });
  });

  describe("fail closed (design 1)", () => {
    const item = (w: World, participantSid: string) => ({ id: "EV_fc", roomName: w.id, roomSid: w.sid, identity: w.identity.callee, participantSid });

    it("removes the verified targets with no database at all, tagged fail_closed, and never throws", async () => {
      const w = await createWorld(db.pool);
      roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
      members = [{ room: w.id, identity: w.identity.callee, sid: "PA_x" }];
      await joinChecker(services({ pool: dead }), controls).failClosed(item(w, "PA_x"));
      expect(members).toEqual([]);
      expect(removals).toEqual([{ path: "fail_closed", room: w.id, identity: w.identity.callee }]);
    });

    it("persists an unfinished removal as a removal item when the database is up, and completes a finished one", async () => {
      const a = await denied();
      await sql("UPDATE livekit_inbox SET work = 'check' WHERE event_id = $1", [a.id]);
      removeMode = "no_effect";
      await joinChecker(services(), controls).failClosed({ id: a.id, roomName: a.w.id, roomSid: a.w.sid,
        identity: a.w.identity.callee, participantSid: a.participantSid });
      expect(await row(a.id)).toMatchObject({ state: "pending", work: "remove", attempts: 1 });
      removeMode = "works";
      await joinChecker(services(), controls).failClosed({ id: a.id, roomName: a.w.id, roomSid: a.w.sid,
        identity: a.w.identity.callee, participantSid: a.participantSid });
      expect(await row(a.id)).toMatchObject({ state: "done" });
    });
  });

  describe("webhook with the join checker", () => {
    let app: FastifyInstance;
    let port: number;
    let lines: string[] = [];
    let dropping = false;

    beforeAll(async () => {
      app = buildWebhookApp({ pool: db.pool, config: db.config, log: (line) => lines.push(line),
        ...joinChecker(services(), controls), controls: { drop: () => dropping } });
      await app.listen({ host: "127.0.0.1", port: 0 });
      port = (app.server.address() as AddressInfo).port;
    });
    afterAll(async () => { await app?.close(); });
    beforeEach(() => { lines = []; dropping = false; });

    it("answers 204 and removes a denied participant before answering", async () => {
      const { w, participantSid } = await denied();
      expect(await postSigned(port, joinedEvent(w, participantSid))).toEqual({ status: 204, body: "" });
      expect(members).toEqual([]);
    });

    it("on a check error (lock budget exhausted) removes the participant fail closed, answers 503 and counts", async () => {
      const w = await createWorld(db.pool);
      roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
      members = [{ room: w.id, identity: w.identity.callee, sid: "PA_eligible" }];
      const tight = buildWebhookApp({ pool: db.pool, config: { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 300 }, log: (line) => lines.push(line),
        ...joinChecker(services({ config: { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 300 } }), controls) });
      await tight.listen({ host: "127.0.0.1", port: 0 });
      const holder = await db.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
        const reply = await postSigned((tight.server.address() as AddressInfo).port, joinedEvent(w, "PA_eligible"));
        expect(reply).toEqual({ status: 503, body: "" });
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
        await tight.close();
      }
      expect(members).toEqual([]);
      expect(removals).toEqual([{ path: "fail_closed", room: w.id, identity: w.identity.callee }]);
      expect(lines.some((line) => line.includes('"livekit_check_failed"'))).toBe(true);
    });

    it("on a database failure at intake removes the participant fail closed and answers 503, never touching the call", async () => {
      const w = await createWorld(db.pool);
      roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
      members = [{ room: w.id, identity: w.identity.callee, sid: "PA_db" }];
      const broken = buildWebhookApp({ pool: dead, config: db.config, ...joinChecker(services({ pool: dead }), controls) });
      await broken.listen({ host: "127.0.0.1", port: 0 });
      try {
        expect(await postSigned((broken.server.address() as AddressInfo).port, joinedEvent(w, "PA_db"))).toEqual({ status: 503, body: "" });
      } finally {
        await broken.close();
      }
      expect(members).toEqual([]);
      expect(removals).toEqual([{ path: "fail_closed", room: w.id, identity: w.identity.callee }]);
      expect((await sql("SELECT state FROM calls WHERE id = $1", [w.id])).rows[0].state).toBe("accepted");
    });

    it("test control: a dropped webhook is acknowledged and stores nothing", async () => {
      const w = await createWorld(db.pool);
      dropping = true;
      const event = joinedEvent(w, "PA_dropped");
      expect(await postSigned(port, event)).toEqual({ status: 204, body: "" });
      expect(await row(event.id)).toBeUndefined();
    });
  });

  it.each(["clean late","fresh late","fresh","clean pause","fresh pause"])("review %s", mode => {
  globalThis.fresh=mode.startsWith("fresh");
  let n=0;
  return judgedRounds(async () => {
    n++;
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 3_000 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    const stood = watchStandstill();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    let firstFreedAt = 0;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
      if (client === a) firstFreedAt = Date.now();
      if (client===a && n===1 && mode.includes("pause")){const end=Date.now()+1000;while(Date.now()<end);}
    };
    let answered = false;
    const sentAt = Date.now();
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone.
    // `b` is let go 3.3 s after the look, past the 3 s budget. Each wait alone is shorter than the budget.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      if(n===1 && mode.includes("late"))await new Promise(r=>setTimeout(r,2600));
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 600 : 0), release(b, seen ? 4_300 : 0)]);
      return seen;
    })();
    try {
      const seen = await released;
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      const stored = await row(event.id);
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      // 3 s budget - 0.5 s to get from the first lock to the second: `a` must be gone 2.5 s after the request was sent.
      // The server's budget starts later than that, so it has used no more.
      const [usedMs, stoodMs] = [firstFreedAt - sentAt, stood()];
      return {
        late: usedMs > 2_500 || stoodMs > 500 ? `first lock let go after ${usedMs} ms, standstill ${stoodMs} ms, seen: ${seen}` : undefined,
        never: () => {
          // Once the wait is seen, `b` stays held past the budget: there is nothing to decide with.
          if (seen) expect([answer?.status === 204, stored?.state === "done"], "decided without the second lock").toEqual([false, false]);
          // The second wait may get only what the first left of the one budget, and 0 would mean no limit at all.
          for (const limit of limits) {
            expect(limit).toBeGreaterThan(0);
            expect(limit).toBeLessThanOrEqual(3_000 - (firstWaitMs ?? 0));
          }
        },
        inTime: () => {
          expect(seen, "no lock wait seen on the call row").toBe(true);
          expect(answer?.status, "no answer, or not 503").toBe(503);
          expect({ state: stored?.state, work: stored?.work }).toEqual({ state: "pending", work: "remove" });
          expect(firstWaitMs, "gave up on the first lock early").toBeDefined();
          expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
        },
      };
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      stood();
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }); }, 60_000);

  it("F-T-019-1221 fallback insert is bounded when intake times out on an uncommitted duplicate", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_wait");
    const listener = buildWebhookApp({ pool: db.pool, config: db.config, ...joinChecker(services()) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query(`INSERT INTO livekit_inbox (event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
      VALUES ($1,'participant_joined',1,$2,$3,$4,$5)`, [event.id,w.id,w.sid,w.identity.callee,"PA_wait"]);
    const response = postSigned((listener.server.address() as AddressInfo).port, event);
    try {
      const observed = await Promise.race([response.then(r => r.status), new Promise(resolve => setTimeout(() => resolve("waiting"), 5500))]);
      const waiting = await sql(`SELECT count(*)::int AS unbounded FROM pg_stat_activity
        WHERE pg_backend_pid() <> pid AND $1::int = ANY(pg_blocking_pids(pid))
          AND query LIKE '%ON CONFLICT (event_id) DO UPDATE SET work%' AND wait_event_type='Lock'`,
      [(await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid]);
      expect([observed, waiting.rows[0].unbounded]).toEqual([503, 0]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await response;
      await listener.close();
    }
  }, 12000);

  it("F-T-019-1203 an ambiguous participant list cannot settle removal", async () => {
    const { id } = await denied();
    members.unshift({ ...members[0]!, sid: "PA_other" });
    await processInboxEvent(services(), id, controls);
    expect(removeCalls).toEqual([]);
    expect(await row(id)).toMatchObject({ state: "pending", work: "remove" });
  });

  it("a slow fallback cannot permanently consume an alert without warning", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const item = { id: joinedEvent(w, "PA_slow").id, roomName: w.id, roomSid: w.sid,
      identity: w.identity.callee, participantSid: "PA_slow" };
    const svc = services({ config: { ...db.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 1 } });
    // Each UPDATE is under 2 s. Together they cross the 2.5 s response deadline.
    await sql(`CREATE FUNCTION slow_updates() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(1.45); RETURN NEW; END $$`);
    await sql("CREATE TRIGGER slow_updates BEFORE UPDATE ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION slow_updates()");
    try {
      await joinChecker(svc).failClosed(item);
    } finally {
      // Wait for any detached transaction to finish.
      await sql("DROP TRIGGER slow_updates ON livekit_inbox");
    }
    expect(await row(item.id)).toMatchObject({ state: "pending", work: "remove" });
    await processInboxEvent(svc, item.id);
    expect([(await row(item.id)).alerted, warned]).toEqual([true, 1]);
  }, 8000);

  it("F-T-019-1204 overlapping attempts claim the warning only once", async () => {
    const { id } = await denied();
    await sql("UPDATE livekit_inbox SET work='remove' WHERE event_id=$1", [id]);
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM livekit_inbox WHERE event_id=$1 FOR UPDATE", [id]);
    listFails = true;
    const svc = services({ config: { ...db.config, ROOM_CLEANUP_ALERT_ATTEMPTS: 1 } });
    const both = Promise.all([processInboxEvent(svc, id), processInboxEvent(svc, id)]);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await holder.query("ROLLBACK");
    holder.release();
    await both;
    expect(warned).toBe(1);
  });

  it("F-T-019-1205 a transient intake failure leaves retryable work if removal fails", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_retry");
    await sql("CREATE SEQUENCE intake_attempt");
    await sql(`CREATE FUNCTION fail_once() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('intake_attempt') = 1 THEN RAISE EXCEPTION 'transient'; END IF;
        RETURN NEW;
      END $$`);
    await sql("CREATE TRIGGER transient BEFORE INSERT ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION fail_once()");
    const listener = buildWebhookApp({ pool: db.pool, config: db.config, ...joinChecker(services(), controls) });
    try {
      await listener.listen({ host: "127.0.0.1", port: 0 });
      expect((await postSigned((listener.server.address() as AddressInfo).port, event)).status).toBe(503);
      expect(await row(event.id)).toMatchObject({ work: "remove", state: "pending", participant_sid: "PA_retry" });
    } finally {
      await listener.close();
      await sql("DROP TRIGGER transient ON livekit_inbox");
    }
  });

  it("F-T-019-1206 production rejects the test webhook drop control", async () => {
    const { readConfig } = await import("./config.js");
    const { AccessToken } = await import("livekit-server-sdk");
    const { createHash } = await import("node:crypto");
    const config = readConfig({ DEPLOY_ENV: "production", DATABASE_URL: db.config.DATABASE_URL,
      REDIS_URL: db.config.REDIS_URL, LIVEKIT_API_KEY: db.config.LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET: "x".repeat(32), DISCOVERY_CURSOR_SECRET: "y".repeat(32), LIVEKIT_URL: "wss://voice.example.com",
      LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", CONSENT_ERA: "1" });
    const w = await createWorld(db.pool);
    const event = joinedEvent(w, "PA_live");
    let dropped = false;
    let listener: FastifyInstance;
    try {
      listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config })),
        controls: { drop: () => { dropped = true; return true; } } });
    } catch { return; }
    try {
      const payload = JSON.stringify(event);
      const jwt = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, { ttl: 60 });
      jwt.sha256 = createHash("sha256").update(payload).digest("base64");
      await listener.inject({ method: "POST", url: "/internal/livekit", payload,
        headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
      expect(dropped).toBe(false);
      expect(await row(event.id)).toBeDefined();
    } finally {
      await listener.close();
    }
  });

  it("F-T-019-1207 retry checks fail closed with targets already read when the DB disappears", async () => {
    await sql("UPDATE livekit_inbox SET retry_at=clock_timestamp()+interval '1 hour' WHERE state='pending'");
    await denied();
    const pool = new Pool({ connectionString: db.config.DATABASE_URL, connectionTimeoutMillis: 2500 });
    const m = media();
    let first = true;
    const rooms = m.rooms;
    m.rooms = async (names) => {
      if (first) {
        first = false;
        await pool.end();
        throw new Error("probe failed");
      }
      return rooms(names);
    };
    await retryInbox(services({ pool, media: m }), controls).catch(() => undefined);
    expect(first).toBe(false);
    expect(members).toEqual([]);
  });

  it("F-T-019-1208 a failed read after denial cannot skip immediate removal", async () => {
    const { w, participantSid } = await denied();
    const event = joinedEvent(w, participantSid);
    const pool = new Pool({ connectionString: db.config.DATABASE_URL, connectionTimeoutMillis: 2500 });
    const query = pool.query.bind(pool);
    // Only the post-decision read of a committed removal fails. Intake, decision and LiveKit are healthy.
    Object.assign(pool, { query: (text: string, values: unknown[]) =>
      text.includes("SELECT event_id") && text.includes("work = 'remove'")
        ? Promise.reject(new Error("unavailable")) : query(text, values) });
    const listener = buildWebhookApp({ pool, config: db.config, ...joinChecker(services({ pool }), controls) });
    try {
      await listener.listen({ host: "127.0.0.1", port: 0 });
      const response = await postSigned((listener.server.address() as AddressInfo).port, event);
      expect((await row(event.id)).work).toBe("remove");
      expect(members).toHaveLength(0);
      expect([204, 503]).toContain(response.status);
    } finally {
      await listener.close();
      await pool.end();
    }
  });

  it("the app's maintenance loop retries due removal items", async () => {
    const { id } = await denied();
    listFails = true;
    await processInboxEvent(services(), id, controls);
    listFails = false;
    await sql("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = $1", [id]);
    const app = buildApp({ ...db, media: media(), maintenance: true });
    try {
      await app.ready();
      const until = Date.now() + 6_000;
      while (Date.now() < until && (await row(id)).state !== "done") await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await row(id)).toMatchObject({ state: "done" });
    } finally {
      await app.close();
    }
  }, 15_000);
});
