import { randomUUID } from "node:crypto";

import { RoomServiceClient } from "livekit-server-sdk";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { Delivery } from "./delivery.js";
import { createWorld, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached } from "./rooms/join-check.js";
import { liveKitMedia, type Media } from "./rooms/media.js";
import { startSweep, sweepPass } from "./rooms/sweep.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1f (join-check design 4.5): the inventory sweep. The first block fakes LiveKit; the D-037 block uses the real one.

const unused = async () => { throw new Error("unused"); };

describe.skipIf(skipDbTests)("inventory sweep (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let rooms: Array<{ name: string; sid: string; metadata: string }>;
  let present: Array<{ room: string; identity: string; sid: string }>;
  let removed: string[];
  let closed: Array<{ callId: string; onlySid?: string | undefined }>;
  let listFails: boolean;
  let removeWorks: boolean;
  let listed: string[];

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await drainDetached(db); });
  afterAll(async () => { await db?.close(); }, 15_000);
  beforeEach(() => { rooms = []; present = []; removed = []; closed = []; listFails = false; removeWorks = true; listed = []; });

  const media: Media = {
    open: unused, occupied: unused,
    probe: async (name) => { const room = rooms.find((candidate) => candidate.name === name); return room ? { nonce: room.metadata, sid: room.sid } : null; },
    rooms: async (names) => {
      if (listFails) throw new Error("LiveKit unreachable");
      return rooms.filter((room) => names.length === 0 || names.includes(room.name));
    },
    participants: async (room) => { listed.push(room); return present.filter((entry) => entry.room === room); },
    remove: async (room, identity) => {
      removed.push(identity);
      if (removeWorks) present = present.filter((entry) => !(entry.room === room && entry.identity === identity));
    },
    close: async (callId, _identities, onlySid) => {
      closed.push({ callId, onlySid });
      rooms = rooms.filter((room) => room.name !== callId);
    },
  };
  const services = (over: Partial<Services["config"]> = {}): Services => ({
    pool: db.pool, config: { ...db.config, ...over }, delivery: new Delivery(undefined), rate: {} as RateLimiter, media, warnRoomCleanup: () => undefined,
  });
  const sql = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  const world = async (state = "accepted"): Promise<World> => {
    const w = await createWorld(db.pool, state);
    rooms.push({ name: w.id, sid: w.sid, metadata: w.nonce });
    return w;
  };
  const join = (w: World, sid = `PA_${randomUUID()}`) => {
    present.push({ room: w.id, identity: w.identity.callee, sid });
    return sid;
  };
  const pass = async (over: Partial<Services["config"]> = {}) => { await sweepPass(services(over)); await drainDetached(db); };
  const pending = async (participantSid: string) => (await sql(
    "SELECT work FROM livekit_inbox WHERE state = 'pending' AND participant_sid = $1", [participantSid])).rows;

  it("F-T-019-7 removes a participant who became ineligible between passes (every pass decides afresh)", async () => {
    const w = await world();
    const sid = join(w);
    await pass();
    expect(removed).toEqual([]);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    await pass();
    expect(removed).toEqual([w.identity.callee]);
    expect(present).toEqual([]);
    expect(await pending(sid)).toEqual([]);
  });

  it("F-T-019-7 does not queue a second removal while one is pending", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    await pass();
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    expect((await sql("SELECT 1 FROM livekit_inbox WHERE participant_sid = $1", [sid])).rowCount).toBe(1);
  });

  it("leaves the room and the participant of an eligible live call alone, pass after pass", async () => {
    const w = await world();
    join(w);
    await pass();
    await pass();
    expect({ removed, closed, rooms: rooms.length }).toEqual({ removed: [], closed: [], rooms: 1 });
    expect((await sql("SELECT 1 FROM room_cleanup WHERE call_id = $1", [w.id])).rowCount).toBe(0);
  });

  it("deletes the room of an ended call that has no record, by the room_started rules", async () => {
    const w = await world("ended");
    await pass();
    expect(closed).toEqual([{ callId: w.id, onlySid: undefined }]);
    expect(rooms).toEqual([]);
  });

  it("binds the repair of a live call's stale room to the listed SID (never a bare name delete)", async () => {
    const w = await world();
    const foreign = `RM_${randomUUID()}`;
    rooms = [{ name: w.id, sid: foreign, metadata: "foreign" }];
    await pass();
    expect(closed).toEqual([{ callId: w.id, onlySid: foreign }]);
  });

  it("ignores rooms that are no call in this database (own_calls scope)", async () => {
    rooms.push({ name: "someone-elses-room", sid: "RM_x", metadata: "" });
    present.push({ room: "someone-elses-room", identity: "x", sid: "PA_x" });
    await pass();
    expect({ closed, removed, listed }).toEqual({ closed: [], removed: [], listed: [] });
  });

  it("treats a failed listing as unknown, never as absence", async () => {
    const w = await world("ended");
    listFails = true;
    await expect(pass()).rejects.toThrow("unreachable");
    expect({ closed, rooms: rooms.length }).toEqual({ closed: [], rooms: 1 });
    listFails = false;
    await pass();
    expect(closed).toEqual([{ callId: w.id, onlySid: undefined }]);
  });

  it("runs at startup and then every interval, and close stops it", async () => {
    let lists = 0;
    const counting: Media = { ...media, rooms: async (names) => { lists += 1; return media.rooms(names); } };
    const sweeping = startSweep({ ...services({ LIVEKIT_INVENTORY_INTERVAL_SECONDS: 1 }), media: counting }, {}, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    await sweeping.close();
    const stopped = lists;
    expect(stopped).toBeGreaterThanOrEqual(2);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(lists).toBe(stopped);
  });

  it("works through the in-scope rooms in name order from a persisted cursor, wrapping after a full cycle", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const made = [await world(), await world(), await world()].sort((x, y) => (x.id < y.id ? -1 : 1));
    for (const w of made) join(w);
    await pass({ LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 });
    expect(listed).toEqual([made[0]!.id, made[1]!.id]);
    listed = [];
    await pass({ LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 });
    expect(listed).toEqual([made[2]!.id]);
    listed = [];
    await pass({ LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 });
    expect(listed).toEqual([made[0]!.id, made[1]!.id]);
  });
});

// D-037 (T-016 F-T-016-13, accepted design 4.5): against the real LiveKit, a room with no live call and no room record
// (provisioning, cleanup or inbox) is deleted by the sweep within one pass, and the room of a live accepted call is not.
describe.skipIf(skipDbTests)("D-037 sweep acceptance with a real LiveKit", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let admin: RoomServiceClient;
  beforeAll(async () => {
    db = await isolatedDatabase();
    admin = new RoomServiceClient(db.config.LIVEKIT_URL, db.config.LIVEKIT_API_KEY, db.config.LIVEKIT_API_SECRET);
  }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  it("deletes a record-less room of an ended call in one pass and keeps the room of a live accepted call", async () => {
    const live = liveKitMedia(db.config);
    const services: Services = { pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter,
      media: live, warnRoomCleanup: () => undefined };
    const ended = await createWorld(db.pool, "ended");
    const accepted = await createWorld(db.pool, "accepted");
    await live.open(ended.id, "late-duplicate-create");
    await db.pool.query("UPDATE calls SET room_sid = $2 WHERE id = $1", [accepted.id, await live.open(accepted.id, accepted.nonce)]);
    try {
      expect((await db.pool.query("SELECT 1 FROM room_cleanup UNION ALL SELECT 1 FROM room_provisioning UNION ALL SELECT 1 FROM livekit_inbox")).rowCount).toBe(0);
      await sweepPass(services);
      await drainDetached(services);
      const names = (await admin.listRooms([ended.id, accepted.id])).map((room) => room.name);
      expect(names).toEqual([accepted.id]);
    } finally {
      await admin.deleteRoom(accepted.id).catch(() => undefined);
      await admin.deleteRoom(ended.id).catch(() => undefined);
    }
  }, 30_000);
});
