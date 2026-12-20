import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, joinedEvent, postSigned, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { joinChecker, processInboxEvent, retryInbox, type JoinControls } from "./rooms/join-check.js";
import type { Media } from "./rooms/media.js";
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

  it("retries only due pending join items and ignores room_started rows", async () => {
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
    expect(await row("EV_rs")).toMatchObject({ state: "pending", attempts: 0 });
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
