// T-041 S4d, Opus review round 4: the real loop, the real join check, the real room provisioning and the shared local
// Postgres. A visit before the first look AT THE CALL'S ROOM, and a return at 28 s: is the empty call ended at 30 s?
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { reconcileAcceptedCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { createWorld, insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import type { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { drainDetached, processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, type Occupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("a visit before the first look at the call's room", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let occupancy: Occupancy;
  let now = 0;
  let serial = 0;
  let duringCreate = async () => undefined as unknown;
  const rooms = new Map<string, { sid: string; nonce: string }>();
  const present = new Map<string, string[]>();
  const media = {
    probe: async (id: string) => rooms.get(id) ?? null,
    open: async (id: string, nonce: string) => {
      await duringCreate(); // the CreateRoom request is on its way
      const sid = `RM_${id}_${serial += 1}`;
      rooms.set(id, { sid, nonce });
      return sid;
    },
    occupied: async () => true,
    close: async (id: string) => { rooms.delete(id); },
    rooms: async (names: string[]) => names.flatMap((name) => {
      const room = rooms.get(name);
      return room ? [{ name, sid: room.sid, metadata: room.nonce }] : [];
    }),
    participants: async (id: string) => (present.get(id) ?? []).map((identity) => ({ identity, sid: `PA_${identity}` })),
    remove: async () => undefined,
  } as unknown as Media;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);
  beforeEach(async () => {
    await db.pool.query("TRUNCATE calls, livekit_inbox CASCADE");
    rooms.clear();
    present.clear();
    occupancy = createOccupancy();
    now = 0;
    duringCreate = async () => undefined;
  });

  const services = (): Services => ({ pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter,
    media, warnRoomCleanup: () => undefined, warnOccupancy: () => undefined, occupancy });
  const look = (seconds: number) => { now = seconds * 1000; return occupancy.pass(services(), () => now); };
  const stateOf = async (id: string) => (await db.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
  const sidOf = async (id: string) => (await db.pool.query<{ room_sid: string | null }>("SELECT room_sid FROM calls WHERE id = $1", [id])).rows[0]!.room_sid;
  const visit = async (w: World) => {
    present.set(w.id, [w.identity.caller]);
    const event = await insertJoin(db.pool, w, { identity: w.identity.caller, rs: (await sidOf(w.id))! });
    expect(await processInboxEvent(services(), event.id)).toBe("allowed");
    await drainDetached(services());
    present.set(w.id, []);
  };
  // As the accept leaves it: accepted, no room yet. The app's own reconcile then creates the room (prepareRoom).
  const accepted = async () => {
    const w = await createWorld(db.pool);
    await db.pool.query("UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL, room_provisioned_once = false WHERE id = $1", [w.id]);
    return w;
  };
  const endedAt = async (w: World, from: number, back: number) => {
    let returned = false;
    for (let second = from; second <= 75; second += 3) {
      if (!returned && second > back) { now = back * 1000; await visit(w); returned = true; }
      await look(second);
      if (await stateOf(w.id) === "ended") return second;
    }
    return Infinity;
  };

  it("control: the room is ready before the first look; visit, look, return at 28 s: ended at 30", async () => {
    const w = await accepted();
    await reconcileAcceptedCalls(services());
    await visit(w);
    await look(0);
    expect(await endedAt(w, 3, 28)).toBe(30);
  });

  it("a look falls into CreateRoom, then the same visit and the same return: ended 30 s after the look at the room", async () => {
    const w = await accepted();
    let seen: string | null | undefined;
    duringCreate = async () => { seen = await sidOf(w.id); await look(0); };
    await reconcileAcceptedCalls(services());
    expect(seen).toBeNull(); // the loop has looked at a call without a room
    expect(await sidOf(w.id)).not.toBeNull();
    now = 1_000;
    await visit(w);
    expect(await endedAt(w, 3, 31)).toBe(33);
  });

  it.each([["caller", 30], ["callee", 60]] as const)(
    "AUTHOR'S OPEN POINT: caller in the old room, room replaced, first look, then the %s comes at 28 s: ended at %i", async (role, expected) => {
      const w = await accepted();
      await reconcileAcceptedCalls(services());
      await visit(w);
      rooms.set(w.id, { sid: "RM_second", nonce: rooms.get(w.id)!.nonce });
      await db.pool.query("UPDATE calls SET room_sid = 'RM_second' WHERE id = $1", [w.id]);
      for (let second = 0; second <= 27; second += 3) await look(second);
      now = 28_000;
      present.set(w.id, [w.identity[role]]);
      const event = await insertJoin(db.pool, w, { identity: w.identity[role], rs: "RM_second" });
      expect(await processInboxEvent(services(), event.id)).toBe("allowed");
      let ended = Infinity;
      for (let second = 30; second <= 75 && ended === Infinity; second += 3) {
        await look(second);
        if (await stateOf(w.id) === "ended") ended = second;
      }
      expect(ended).toBe(expected);
    });

  it("the same without the return: ended 30 s after the look at the room", async () => {
    const w = await accepted();
    duringCreate = () => look(0);
    await reconcileAcceptedCalls(services());
    now = 1_000;
    await visit(w);
    expect(await endedAt(w, 3, 1_000)).toBe(33);
  });
});
