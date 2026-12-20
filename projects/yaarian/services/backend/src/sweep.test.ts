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

// PR #123 at 53e7fbd. Insert before the first F-T-019-2021 test in services/backend/src/sweep.test.ts.
// From projects/yaarian with shared built and local compose running, run
// npm test -w @yaarian/backend -- src/sweep.test.ts --no-file-parallelism -t '2061.*R2'
  it("F-T-019-2061 R2 must not duplicate removal work on a failed sweep insert", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    await sql(`ALTER TABLE livekit_inbox ADD CONSTRAINT test_insert_fault
      CHECK (kind <> 'participant_joined' OR work <> 'check' OR room_name IS DISTINCT FROM '${w.id}') NOT VALID`);
    try {
      await pass();
      await pass();
      expect(await pending(sid)).toEqual([{ work: "remove" }]);
    } finally { await sql("ALTER TABLE livekit_inbox DROP CONSTRAINT test_insert_fault"); }
  });

// PR #123 round 2 (Opus second reviewer), F-T-019-2081. Paste inside the describe block of
// projects/yaarian/services/backend/src/sweep.test.ts (uses its world/join/pending/services/media helpers).
// Expected at 53e7fbd: FAIL (two or more pending removal rows for one participant).
// At 0c763b6 the pre-check `continue` skipped a participant with a pending removal, so this held.

  it("F-T-019-2081 a sweep decision that fails closed adds no second pending removal", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    // Each later pass: the listing and the observation succeed, then the decision's own probe of the room fails once
    // (named call 1: room_started probe, 2 and 3: observation, 4: the participant decision's probe).
    let named = 0;
    let blips = 0;
    const blip: Media = { ...media, rooms: async (names) => {
      if (names.length && ++named === 4) { blips += 1; throw new Error("probe blip"); }
      return media.rooms(names);
    } };
    for (let i = 0; i < 3; i++) {
      named = 0;
      await sweepPass({ ...services(), media: blip });
      await drainDetached(db);
    }
    expect(blips).toBe(3);
    // F-T-019-7: only pending removal work is deduplicated, so exactly one removal item stays pending.
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
  });

  it("F-T-019-2021 checks participants of the replacement generation listed by name", async () => {
    const w = await world();
    const old = rooms.map(r => ({ ...r }));
    const replacing: Media = { ...media, rooms: async names => {
      if (names.length) return media.rooms(names);
      // Between the inventory snapshot and processing, an empty room expired,
      // repair settled B, B joined, and suspension took effect.
      const sid = "RM_" + randomUUID();
      rooms = [{ name: w.id, sid, metadata: "nonceB" }];
      await sql("UPDATE calls SET room_sid=$2, room_nonce='nonceB' WHERE id=$1", [w.id, sid]);
      join(w);
      await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
      return old;
    } };
    await sweepPass({ ...services(), media: replacing });
    await drainDetached(db);
    expect(listed).toContain(w.id);
    expect(closed).toEqual([]);
    expect(removed).toEqual([w.identity.callee]);
  });

  it("F-T-019-2022 deduplicates a removal committed during a sweep decision", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    // A previous sweep stopped after committing a check. Maintenance resumes it
    // between this sweep's duplicate lookup and denial commit.
    const prior = "swp_ev_" + randomUUID();
    await sql(`INSERT INTO livekit_inbox(event_id,kind,event_created_at,room_name,room_sid,identity,participant_sid)
      VALUES ($1,'participant_joined',1,$2,$3,$4,$5)`, [prior,w.id,w.sid,w.identity.callee,sid]);
    const { processInboxEvent } = await import("./rooms/join-check.js");
    let raced = false;
    const interleave: Media = { ...media, rooms: async names => {
      if (!raced && names.length && listed.length) {
        raced = true;
        expect(await processInboxEvent(services(), prior)).toBe("denied");
      }
      return media.rooms(names);
    } };
    await sweepPass({ ...services(), media: interleave });
    expect(raced).toBe(true);
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
  });

  it("F-T-019-2023 still expires a call in section 2 when a removal is pending", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    removeWorks = false;
    await pass();
    expect(await pending(sid)).toEqual([{ work: "remove" }]);
    // Model crossing the hard deadline after room_started but before the participant decision.
    const crossing: Media = { ...media, participants: async name => {
      await sql("UPDATE calls SET accepted_at=clock_timestamp()-interval '2 days' WHERE id=$1", [w.id]);
      return media.participants(name);
    } };
    await sweepPass({ ...services(), media: crossing });
    await drainDetached(db);
    expect((await sql("SELECT state FROM calls WHERE id=$1", [w.id])).rows[0].state).toBe("ended");
  });

  it("F-T-019-2024 respects a two-pass cycle even when the tail room leaves", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const [a,b,c,d] = [await world(), await world(), await world(), await world()]
      .sort((x,y) => x.id < y.id ? -1 : 1) as [World,World,World,World];
    const incoming = rooms.find(r => r.name === a.id)!;
    rooms = rooms.filter(r => r.name !== a.id);
    join(c);
    const config = { LIVEKIT_INVENTORY_ROOMS_PER_PASS: 2 };
    await pass(config);
    expect(listed).toEqual([b.id,c.id]);
    // Three rooms throughout. The room after the cursor goes away, another opens before it.
    rooms = [...rooms.filter(r => r.name !== d.id), incoming];
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [c.callee]);
    listed = [];
    await pass(config);
    await pass(config);
    expect(listed).toContain(c.id);
    expect(removed).toEqual([c.identity.callee]);
  });

  it("F-T-019-2025 reaches a suspended participant within one default interval plus removal", async () => {
    await sql("DELETE FROM livekit_sweep_cursor");
    const worlds: World[] = [];
    for (let i = 0; i < 17; i++) worlds.push(await world());
    const w = worlds.sort((a,b) => a.id < b.id ? -1 : 1).at(-1)!;
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    const slow: Media = { ...media, participants: async name => {
      if (name !== w.id) await new Promise(resolve => setTimeout(resolve, 1300));
      return media.participants(name);
    } };
    const timer = startSweep({ ...services({ LIVEKIT_INVENTORY_INTERVAL_SECONDS: 15,
      LIVEKIT_INVENTORY_ROOMS_PER_PASS: 50 }), media: slow }, {}, () => {});
    try {
      // All RPCs succeed within 2 seconds. Give even the instant removal the entire 5 s budget.
      await new Promise(resolve => setTimeout(resolve, 20100));
      expect(removed).toContain(w.identity.callee);
    } finally { await timer.close(); }
  }, 45000);

  it("F-T-019-2026 fails closed if inserting an already listed participant fails", async () => {
    const w = await world();
    join(w);
    await sql("UPDATE accounts SET status='suspended' WHERE id=$1", [w.callee]);
    // A write fault limited to new participant check rows; removal and retention are available.
    await sql(`ALTER TABLE livekit_inbox ADD CONSTRAINT test_insert_fault
      CHECK (kind <> 'participant_joined' OR work <> 'check' OR room_name IS DISTINCT FROM '${w.id}') NOT VALID`);
    try {
      await sweepPass(services()).catch(() => undefined);
      await drainDetached(db);
      expect(listed).toContain(w.id);
      expect(removed).toEqual([w.identity.callee]);
    } finally { await sql("ALTER TABLE livekit_inbox DROP CONSTRAINT test_insert_fault"); }
  });

  it("F-T-019-2027 bounds pending room_started work when a named probe stays unavailable", async () => {
    const w = await world();
    const partial: Media = { ...media, rooms: async names => {
      if (names.length) throw new Error("named probe unavailable");
      return media.rooms(names);
    } };
    for (let i = 0; i < 3; i++) await sweepPass({ ...services(), media: partial });
    await drainDetached(db);
    const pendingRooms = await sql(`SELECT attempts FROM livekit_inbox WHERE state='pending'
      AND kind='room_started' AND room_sid=$1`, [w.sid]);
    expect(pendingRooms.rows).toHaveLength(1);
  });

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

  it("F-T-019-2004 a pending check row for the participant does not suppress the sweep's own decision", async () => {
    const w = await world();
    const sid = join(w);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.callee]);
    await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
      VALUES ($1,'participant_joined',1,$2,$3,$4,$5, clock_timestamp() + interval '1 hour')`,
    [`EV_${randomUUID()}`, w.id, w.sid, w.identity.callee, sid]);
    await pass();
    expect(removed).toEqual([w.identity.callee]);
  });

  it("F-T-019-2004 leaves a room listed twice under one name alone (an uncertain listing)", async () => {
    const w = await world("ended");
    rooms.push({ name: w.id, sid: `RM_${randomUUID()}`, metadata: "other" });
    await pass();
    expect({ closed, listed }).toEqual({ closed: [], listed: [] });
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
