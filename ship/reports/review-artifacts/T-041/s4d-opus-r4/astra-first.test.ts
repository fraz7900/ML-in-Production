import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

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

  const enters = (w: World, identity: string) =>
    lk.present.set(w.id, [...(lk.present.get(w.id) ?? []).filter((other) => other !== identity), identity]);
  // LiveKit lets the person in, and the join check allows it.
  const allowed = async (w: World, identity: string, on = services()) => {
    const event = await insertJoin(db.pool, w, { identity });
    expect(await processInboxEvent(on, event.id)).toBe("allowed");
    await drainDetached(on);
  };
  const onceAnswering = (id: string, action: () => Promise<void>) => {
    lk.state.onAnswer = async (asked) => {
      if (asked !== id) return;
      lk.state.onAnswer = async () => undefined;
      await action();
    };
  };
  const failedLooks = async (id: string, ...seconds: number[]) => {
    lk.failing.add(id);
    for (const second of seconds) await expect(at(second)).rejects.toThrow();
    lk.failing.delete(id);
  };


 it.each(["before","during","after"])("same identity allowed %s first poll then returns between polls",async when=>{
    const w=await world(), a=w.identity.caller;
    async function briefVisit(){
      enters(w,a);await allowed(w,a);lk.present.set(w.id,[]);
    }
    if(when==="before")await briefVisit();
    if(when==="during")onceAnswering(w.id,briefVisit);
    await at(0);
    if(when==="after")await briefVisit();
    await passes(3,6,9,12,15,18,21,24,27);
    now=28_000;await briefVisit();
    let ended;
    for(let t=30;t<=66;t+=3){await at(t);if(await stateOf(w.id)==="ended"){ended=t;break}}
    console.log(when,ended);
    expect(ended).toBe(when==="before"?30:33);
 });
});
