import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { reconcileAcceptedCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { createWorld, insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import type { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { createLogging } from "../../projects/yaarian/services/backend/src/logging.js";
import { PairLockScenario, type Role, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { drainDetached, processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, startOccupancy, type Occupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";
import { seedPracticeCall } from "../../projects/yaarian/services/backend/src/test-practice-call.js";

// T-041 S4d (t041-s4-rooms.md sections 4, 5, 7, 8; D-302): an accepted call with fewer than two people in its LiveKit room
// for 30 s ends. The time is an argument of the pass, so nothing here sleeps.

function fakeLiveKit() {
  const rooms = new Map<string, { sid: string; nonce: string }>();
  const present = new Map<string, string[]>();
  const failing = new Set<string>();
  const removed: string[] = [];
  const asked: string[] = [];
  const unhooked = (async () => undefined) as (id: string) => Promise<void>;
  // `onAsk` runs before LiveKit reads the room, `onAnswer` after it has, while the answer is on its way.
  const state = { down: false, closeFails: false, onAsk: unhooked, onAnswer: unhooked };
  const media: Media = {
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { rooms.set(id, { sid: `RM_${id}`, nonce }); return `RM_${id}`; },
    occupied: async () => true,
    close: async (id) => {
      if (state.down || state.closeFails) throw new Error("close failed");
      rooms.delete(id);
    },
    rooms: async (names) => {
      if (state.down) throw new Error("LiveKit unreachable");
      return names.flatMap((name) => {
        const room = rooms.get(name);
        return room ? [{ name, sid: room.sid, metadata: room.nonce }] : [];
      });
    },
    participants: async (id) => {
      asked.push(id);
      await state.onAsk(id);
      if (state.down || failing.has(id)) throw new Error("LiveKit unreachable");
      const answer = (present.get(id) ?? []).map((identity) => ({ identity, sid: `PA_${identity}` }));
      await state.onAnswer(id);
      return answer;
    },
    remove: async (id, identity) => {
      removed.push(identity);
      present.set(id, (present.get(id) ?? []).filter((other) => other !== identity));
    },
  };
  return { media, rooms, present, failing, removed, asked, state };
}

describe.skipIf(skipDbTests)("occupancy loop (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let lk: ReturnType<typeof fakeLiveKit>;
  let occupancy: Occupancy;
  let codes: string[];
  let now: number;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);
  beforeEach(async () => {
    await db.pool.query("TRUNCATE calls, livekit_inbox CASCADE");
    lk = fakeLiveKit();
    occupancy = createOccupancy();
    codes = [];
    now = 0;
  });

  const services = (pool = db.pool): Services => ({
    pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media: lk.media,
    warnRoomCleanup: () => undefined, warnOccupancy: (code) => { codes.push(code); }, occupancy,
  });
  const clock = () => now;
  const at = (seconds: number) => { now = seconds * 1000; return occupancy.pass(services(), clock); };
  const passes = async (...seconds: number[]) => { for (const second of seconds) await at(second); };
  const stateOf = async (id: string) => (await db.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
  const rowsOf = async (table: "room_cleanup" | "room_provisioning", id: string) =>
    (await db.pool.query(`SELECT 1 FROM ${table} WHERE call_id = $1`, [id])).rowCount;
  const world = async (): Promise<World> => {
    const w = await createWorld(db.pool);
    lk.rooms.set(w.id, { sid: w.sid, nonce: w.nonce });
    return w;
  };
  const practice = async () => {
    const people = await createWorld(db.pool, "ended");
    const sid = `RM_${randomUUID()}`;
    const seeded = await seedPracticeCall(db.pool, people.caller, people.callee,
      { roomSid: sid, roomNonce: `room_${randomUUID()}`, roomReadyAt: new Date() });
    lk.rooms.set(seeded.callId, { sid, nonce: "n" });
    return { id: seeded.callId, caller: people.caller, callee: people.callee };
  };


  it.each(["absent", "stays", "one good look"])("first allowed B at 21.1 through 29.9, %s", async mode => {
    const w = await world()
    const {caller:a, callee:b} = w.identity
    lk.present.set(w.id,[a])
    const s = services()
    async function allow(identity:string) {
      const event = await insertJoin(db.pool,w,{identity})
      expect(await processInboxEvent(s,event.id)).toBe("allowed")
      await drainDetached(s)
    }
    await allow(a)
    await passes(0,3,6,9,12,15,18,21)
    now=21100
    lk.present.set(w.id,[a,b])
    await allow(b)
    lk.failing.add(w.id)
    await expect(at(24)).rejects.toThrow()
    if(mode==="one good look") { lk.failing.clear(); await at(27) }
    else await expect(at(27)).rejects.toThrow()
    expect(await stateOf(w.id)).toBe("accepted")
    lk.failing.clear()
    now=29900
    if (mode !== "stays") lk.present.set(w.id,[a])
    await at(30)
    expect(await stateOf(w.id)).toBe("accepted")
  })
  it("cleanup can push a pass over ten after a real end", async()=>{
    const w = await world()
    await passes(0,9,18,27)
    lk.media.close = async () => { now+=7800 }
    const rooms = lk.media.rooms
    lk.media.rooms = async ids => { now+=1700; return rooms(ids) }
    lk.state.onAsk = async () => {now+=900}
    await at(30)
    expect(codes).toEqual(["call_occupancy_slow"])
    expect(await stateOf(w.id)).toBe("accepted")
  })
})
