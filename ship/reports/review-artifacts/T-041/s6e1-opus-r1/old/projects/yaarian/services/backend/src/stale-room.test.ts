import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { Delivery } from "./delivery.js";
import { createWorld, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached, JoinCheckError, processInboxEvent, retryInbox } from "./rooms/join-check.js";
import { retryRoomCleanup, type Media, type RoomInfo } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1e (join-check design 3 and 4.3): due-now cleanup, the room_started handler and the stale-SID-bound repair.
// Media is faked (no LiveKit needed); the token route against the real LiveKit is in backend.test.ts.

const unused = async () => { throw new Error("unused"); };

describe.skipIf(skipDbTests)("stale room repair and room_started (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let live: RoomInfo[];
  let closed: Array<{ callId: string; identities: string[] }>;
  let probeFails: boolean;
  let closeFails: boolean;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await drainDetached(db); });
  afterAll(async () => { await db?.close(); }, 15_000);
  // F-T-019-2111: retryRoomCleanup and retryInbox sweep the whole schema, and every test shares it. A record an earlier
  // test left behind (postponed 1 to 5 s by a failed close) becomes due on wall-clock time and is then closed or decided
  // by a later test's pass, changing `closed` and the rows it asserts. Each test starts with no records but its own.
  beforeEach(async () => {
    live = []; closed = []; probeFails = false; closeFails = false;
    await db.pool.query("DELETE FROM room_cleanup");
    await db.pool.query("DELETE FROM livekit_inbox");
  });

  const find = async (name: string) => {
    if (probeFails) throw new Error("LiveKit unreachable");
    return live.filter((room) => room.name === name);
  };
  const media: Media = {
    open: unused, occupied: unused, participants: unused, remove: unused,
    rooms: async (names) => (await find(names[0]!)),
    probe: async (name) => { const room = (await find(name))[0]; return room ? { nonce: room.metadata, sid: room.sid } : null; },
    close: async (callId, identities) => {
      closed.push({ callId, identities });
      if (closeFails) throw new Error("LiveKit unreachable");
      live = live.filter((room) => room.name !== callId);
    },
  };
  const services = (): Services => ({
    pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media, warnRoomCleanup: () => undefined,
  });
  const sql = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  const world = async (state = "accepted"): Promise<World> => {
    const w = await createWorld(db.pool, state);
    live = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    return w;
  };
  const started = async (w: World, sid = w.sid) => {
    const id = `EV_${randomUUID()}`;
    await sql("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ($1,'room_started',1,$2,$3)", [id, w.id, sid]);
    return id;
  };
  const row = async (id: string) => (await sql("SELECT * FROM livekit_inbox WHERE event_id = $1", [id])).rows[0];
  const cleanup = async (w: World) => (await sql("SELECT *, retry_at <= clock_timestamp() AS due FROM room_cleanup WHERE call_id = $1", [w.id])).rows;
  const generation = async (w: World) => (await sql(
    "SELECT state, room_ready_at IS NOT NULL AS ready, room_nonce, room_sid, room_retry_at <= clock_timestamp() AS retry_due FROM calls WHERE id = $1", [w.id])).rows[0];
  const intact = (w: World) => ({ state: "accepted", ready: true, room_nonce: w.nonce, room_sid: w.sid });
  const staleRow = (w: World, sid: string, attempts = 0) =>
    sql("INSERT INTO room_cleanup (call_id, stale_sid, attempts) VALUES ($1,$2,$3)", [w.id, sid, attempts]);

  it.each([[2500, "error"], [5100, "done"]] as const)("F-T-019-1923 room_started COMMIT observed at %i uses Dc", async (at, expected) => {
    const w = await world();
    const id = await started(w);
    const { joinClock } = await import("./rooms/join-phases.js");
    const now = joinClock.now;
    let tick = 0;
    joinClock.now = () => tick;
    const s = services();
    let commits = 0;
    s.pool = Object.assign(Object.create(db.pool), {
      async connect() {
        const client = await db.pool.connect();
        return {
          release: () => client.release(),
          async query(text: string, args: unknown[]) {
            const result = await client.query(text, args);
            if (text === "COMMIT" && ++commits === 2) tick = at;
            if (text.includes("UPDATE livekit_inbox SET state") && at === 5100) tick = 4900;
            return result;
          },
        };
      },
    });
    try {
      const outcome = await processInboxEvent(s, id, undefined, 5000).catch(() => "error");
      expect(commits).toBe(2);
      expect(await row(id)).toMatchObject({ state: "done" });
      expect(outcome).toBe(expected);
    } finally {
      joinClock.now = now;
    }
  });

  it.each(["ended", "expired", "declined", "cancelled", "ringing"])(
    "room_started for a %s call makes its cleanup due now, keeping attempts, age and alert, and needs no probe", async (state) => {
      const w = await world(state);
      await sql(`INSERT INTO room_cleanup (call_id, attempts, alerted, stale_sid, created_at, retry_at)
        VALUES ($1, 3, true, 'RM_old', clock_timestamp() - interval '1 hour', clock_timestamp() + interval '30 seconds')`, [w.id]);
      probeFails = true;
      closeFails = true;
      const id = await started(w);
      expect(await processInboxEvent(services(), id)).toBe("done");
      expect(await row(id)).toMatchObject({ state: "done", room_name: null, room_sid: null });
      await drainDetached(db);
      expect(closed.map((entry) => entry.callId)).toEqual([w.id]);
      const [kept] = await cleanup(w);
      expect(kept).toMatchObject({ attempts: 4, alerted: true, stale_sid: null });
      expect(Date.now() - kept.created_at.getTime()).toBeGreaterThan(59 * 60_000);
    });

  it.each([["the event's SID", undefined], ["an old SID", "RM_old"]])(
    "room_started leaves a current, matching generation alone (decided on the probe, %s)", async (_name, sid) => {
      const w = await world();
      const id = await started(w, sid);
      expect(await processInboxEvent(services(), id)).toBe("done");
      expect(await row(id)).toMatchObject({ state: "done" });
      expect(await cleanup(w)).toEqual([]);
      expect(await generation(w)).toMatchObject(intact(w));
      expect(closed).toEqual([]);
    });

  it("F-T-019-1924 a failed room_started retry stops waiting at Dw during postpone and alert", async () => {
    const w = await world();
    const id = await started(w);
    probeFails = true;
    await sql("UPDATE livekit_inbox SET attempts=100 WHERE event_id=$1", [id]);
    await sql(`CREATE FUNCTION delay_record() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(1.65); RETURN NEW; END $$`);
    await sql("CREATE TRIGGER delay_record BEFORE UPDATE ON livekit_inbox FOR EACH ROW EXECUTE FUNCTION delay_record()");
    try {
      const start = performance.now();
      await retryInbox(services());
      const elapsed = performance.now() - start;
      await drainDetached(db);
      expect(await row(id)).toMatchObject({ attempts: 101, alerted: true });
      expect(elapsed).toBeLessThan(3000);
    } finally {
      await sql("DROP TRIGGER delay_record ON livekit_inbox");
    }
  });

  it("room_started with provisioning pending leaves the room and makes the call's room retry due now", async () => {
    const w = await world();
    await sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'repair', 'sending')", [w.id, w.nonce]);
    await sql("UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL, room_retry_at = clock_timestamp() + interval '1 hour' WHERE id = $1", [w.id]);
    expect(await processInboxEvent(services(), await started(w))).toBe("done");
    expect(await generation(w)).toMatchObject({ ready: false, retry_due: true });
    expect(await cleanup(w)).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("room_started for an absent room, or a room that is no call of ours, changes nothing", async () => {
    const w = await world();
    live = [];
    expect(await processInboxEvent(services(), await started(w))).toBe("done");
    expect(await cleanup(w)).toEqual([]);
    expect(await generation(w)).toMatchObject(intact(w));
    const id = `EV_${randomUUID()}`;
    await sql("INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ($1,'room_started',1,'call_not_ours','RM_x')", [id]);
    expect(await processInboxEvent(services(), id)).toBe("ignored");
    expect(await row(id)).toMatchObject({ state: "done" });
  });

  it.each([
    ["another SID", { sid: "RM_other" }],
    ["another nonce", { metadata: "room_other" }],
  ])("room_started with %s on a live call starts the repair bound to the probed SID and keeps the generation", async (_name, over) => {
    const w = await world();
    live = [{ name: w.id, sid: w.sid, metadata: w.nonce, ...over }];
    closeFails = true;
    expect(await processInboxEvent(services(), await started(w))).toBe("done");
    await drainDetached(db);
    expect(await cleanup(w)).toMatchObject([{ stale_sid: live[0]!.sid }]);
    expect(await generation(w)).toMatchObject(intact(w));
    expect(closed.map((entry) => entry.callId)).toEqual([w.id]);
  });

  it("room_started on a legacy call (no retained SID) is repaired, and a probe error is a check error that retryInbox retries", async () => {
    const w = await world();
    await sql("UPDATE calls SET room_sid = NULL WHERE id = $1", [w.id]);
    const id = await started(w);
    probeFails = true;
    await expect(processInboxEvent(services(), id)).rejects.toBeInstanceOf(JoinCheckError);
    expect(await row(id)).toMatchObject({ state: "pending" });
    expect(await cleanup(w)).toEqual([]);
    probeFails = false;
    closeFails = true;
    await retryInbox(services());
    await drainDetached(db);
    expect(await row(id)).toMatchObject({ state: "done" });
    expect(await cleanup(w)).toMatchObject([{ stale_sid: w.sid }]);
  });

  it("cleanRoom closes only a room whose SID is the recorded stale SID, then clears the generation for a fresh create", async () => {
    const w = await world();
    live = [{ name: w.id, sid: "RM_stale", metadata: "room_late" }];
    await staleRow(w, "RM_stale");
    await retryRoomCleanup(services());
    expect(closed).toEqual([{ callId: w.id, identities: expect.arrayContaining([w.identity.caller, w.identity.callee]) }]);
    expect(await cleanup(w)).toEqual([]);
    expect(await generation(w)).toEqual({ state: "accepted", ready: false, room_nonce: null, room_sid: null, retry_due: true });
  });

  it("cleanRoom goes straight to the generation reset when the stale room is already absent", async () => {
    const w = await world();
    live = [];
    await staleRow(w, "RM_stale");
    await retryRoomCleanup(services());
    expect(closed).toEqual([]);
    expect(await cleanup(w)).toEqual([]);
    expect(await generation(w)).toMatchObject({ ready: false, room_nonce: null, room_sid: null, retry_due: true });
  });

  it("cleanRoom deletes nothing when the room has another SID: it decides that room as a room_started, keeping attempts", async () => {
    const w = await world();
    live = [{ name: w.id, sid: "RM_newer", metadata: "room_newer" }];
    await staleRow(w, "RM_stale", 2);
    await retryRoomCleanup(services());
    expect(closed).toEqual([]);
    expect(await cleanup(w)).toMatchObject([{ stale_sid: "RM_newer", attempts: 3, due: true }]);
    expect(await generation(w)).toMatchObject(intact(w));
    live = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    await sql("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [w.id]);
    await sql("UPDATE room_cleanup SET stale_sid = 'RM_gone' WHERE call_id = $1", [w.id]);
    await retryRoomCleanup(services());
    expect(closed).toEqual([]);
    expect(await cleanup(w)).toEqual([]);
    expect(await generation(w)).toMatchObject(intact(w));
  });

  it("F-T-019-1925 a new SID after the deadline is handled like fresh room_started", async () => {
    const w = await world();
    await staleRow(w, "RM_stale");
    live = [{ name: w.id, sid: "RM_other", metadata: "room_late" }];
    await sql("UPDATE calls SET accepted_at=clock_timestamp() - interval '7 days' WHERE id=$1", [w.id]);
    await retryRoomCleanup(services());
    expect((await generation(w)).state).toBe("ended");
  });

  it("room_started on an accepted call whose repair row is backed off makes it due now and binds it to the probed room", async () => {
    const w = await world();
    live = [{ name: w.id, sid: "RM_y", metadata: "room_y" }];
    await sql(`INSERT INTO room_cleanup (call_id, stale_sid, attempts, retry_at)
      VALUES ($1, 'RM_x', 2, clock_timestamp() + interval '30 seconds')`, [w.id]);
    expect(await processInboxEvent(services(), await started(w, "RM_y"))).toBe("done");
    expect(await cleanup(w)).toMatchObject([{ stale_sid: "RM_y", attempts: 2, due: true }]);
    expect(closed).toEqual([]);
  });

  it("cleanRoom postpones, and keeps the generation, on a probe error or a failed close", async () => {
    const w = await world();
    live = [{ name: w.id, sid: "RM_stale", metadata: "room_late" }];
    await staleRow(w, "RM_stale");
    probeFails = true;
    await retryRoomCleanup(services());
    expect(await cleanup(w)).toMatchObject([{ attempts: 1, stale_sid: "RM_stale" }]);
    probeFails = false;
    closeFails = true;
    await sql("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [w.id]);
    await retryRoomCleanup(services());
    expect(await cleanup(w)).toMatchObject([{ attempts: 2, stale_sid: "RM_stale" }]);
    expect(await generation(w)).toMatchObject(intact(w));
  });

  it("a stale SID on a call that is no longer accepted binds nothing: any room is closed", async () => {
    const w = await world("ended");
    live = [{ name: w.id, sid: "RM_other", metadata: "room_other" }];
    await staleRow(w, "RM_stale");
    await retryRoomCleanup(services());
    expect(closed.map((entry) => entry.callId)).toEqual([w.id]);
    expect(await cleanup(w)).toEqual([]);
  });
});
