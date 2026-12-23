// T-041 S4d, Opus review round 1. Each test states the rule; a red test is the reproduction of the finding it names.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "../../projects/yaarian/node_modules/vitest/dist/index.js";

import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { createWorld, insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import type { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { drainDetached, processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { createOccupancy, type Occupancy } from "../../projects/yaarian/services/backend/src/rooms/occupancy.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("occupancy races, with the real join check", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let occupancy: Occupancy;
  let now = 0;
  let codes: string[] = [];
  let closeTakes = 0;
  const rooms = new Map<string, { sid: string; nonce: string }>();
  const present = new Map<string, string[]>();
  // Runs after LiveKit has read who is there and before its answer reaches the server.
  let inFlight: (id: string) => Promise<void> = async () => undefined;

  const media: Media = {
    probe: async (id) => rooms.get(id) ?? null,
    open: async () => "unused",
    occupied: async () => true,
    close: async (id) => { now += closeTakes; rooms.delete(id); },
    rooms: async (names) => names.flatMap((name) => {
      const room = rooms.get(name);
      return room ? [{ name, sid: room.sid, metadata: room.nonce }] : [];
    }),
    participants: async (id) => {
      const answer = (present.get(id) ?? []).map((identity) => ({ identity, sid: `PA_${identity}` }));
      await inFlight(id);
      return answer;
    },
    remove: async () => undefined,
  };

  beforeAll(async () => { db = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await db?.close(); }, 30_000);
  beforeEach(async () => {
    await db.pool.query("TRUNCATE calls, livekit_inbox CASCADE");
    occupancy = createOccupancy();
    now = 0;
    codes = [];
    closeTakes = 0;
    rooms.clear();
    present.clear();
    inFlight = async () => undefined;
  });

  const services = (): Services => ({
    pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media,
    warnRoomCleanup: () => undefined, warnOccupancy: (code) => { codes.push(code); }, occupancy,
  });
  const at = (seconds: number) => { now = seconds * 1000; return occupancy.pass(services(), () => now); };
  const stateOf = async (id: string) =>
    (await db.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
  const world = async (): Promise<World> => {
    const w = await createWorld(db.pool);
    rooms.set(w.id, { sid: w.sid, nonce: w.nonce });
    return w;
  };
  // LiveKit lets the person in and the server's join check allows it.
  const joins = async (w: World, identity: string) => {
    present.set(w.id, [...(present.get(w.id) ?? []).filter((other) => other !== identity), identity]);
    const event = await insertJoin(db.pool, w, { identity });
    const outcome = await processInboxEvent(services(), event.id);
    await drainDetached(services());
    return outcome;
  };
  const leaves = (w: World, identity: string) =>
    present.set(w.id, (present.get(w.id) ?? []).filter((other) => other !== identity));

  it("F-T-041-841: a return allowed while the deciding answer is on its way must stop the end", async () => {
    const w = await world();
    const [a, b] = [w.identity.caller, w.identity.callee];
    present.set(w.id, [a, b]);
    await at(0);
    leaves(w, b);
    for (let second = 3; second <= 30; second += 3) await at(second);
    expect(await stateOf(w.id)).toBe("accepted");
    // Both connections change between two looks: A drops, B is back.
    leaves(w, a);
    expect(await joins(w, b)).toBe("allowed");
    // The look at 33 s: LiveKit answers "B". Before the answer is noted, A is back and the server allows it.
    inFlight = async () => {
      inFlight = async () => undefined;
      now += 50;
      expect(await joins(w, a)).toBe("allowed");
    };
    await at(33);
    expect(present.get(w.id)?.sort()).toEqual([a, b].sort());
    expect(await stateOf(w.id)).toBe("accepted");
  });

  it("control for 841: the same return just after the answer was noted is kept by the mark", async () => {
    const w = await world();
    const [a, b] = [w.identity.caller, w.identity.callee];
    present.set(w.id, [a, b]);
    await at(0);
    leaves(w, b);
    for (let second = 3; second <= 30; second += 3) await at(second);
    leaves(w, a);
    await joins(w, b);
    // A second accepted call answers later, so the first call's answer is noted before A's return is allowed.
    const other = await world();
    present.set(other.id, ["x", "y"]);
    inFlight = async (id) => {
      if (id !== other.id) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await joins(w, a)).toBe("allowed");
    };
    await at(33);
    expect(await stateOf(w.id)).toBe("accepted");
  });

  it("F-T-041-842: an end must not rest on a picture of the room that is more than 3 s old", async () => {
    const w = await world();
    const [a, b] = [w.identity.caller, w.identity.callee];
    present.set(w.id, [a]);
    for (let second = 0; second <= 27; second += 3) await at(second);
    const other = await world();
    present.set(other.id, ["x", "y"]);
    // LiveKit reads the room at 30 s, the answer comes 1.9 s later (inside the 2 s limit). B is in at 30.1 s, but its
    // webhook is lost. Another room answers after that, and the end starts 4.8 s after LiveKit looked.
    inFlight = async (id) => {
      if (id === w.id) { present.set(w.id, [a, b]); now += 1_900; return; }
      await new Promise((resolve) => setTimeout(resolve, 20));
      now += 2_900;
    };
    await at(30);
    expect(now).toBe(34_800);
    expect(await stateOf(w.id)).toBe("accepted");
  });

  it("F-T-041-843 (what the rule does): B is back for a moment between any two looks, each time allowed", async () => {
    const w = await world();
    const [a, b] = [w.identity.caller, w.identity.callee];
    present.set(w.id, [a, b]);
    await at(0);
    leaves(w, b);
    let allowed = 0;
    let ended = 0;
    for (let second = 3; second <= 60 && !ended; second += 3) {
      await at(second);
      if (await stateOf(w.id) !== "accepted") { ended = second; break; }
      if (await joins(w, b) === "allowed") allowed += 1;
      leaves(w, b);
    }
    console.log(`843: allowed returns ${allowed}, ended at ${ended} s`);
    expect({ allowed, ended }).toEqual({ allowed: 10, ended: 33 });
  });

  it("one slow clean-up a pass: how five calls that are due together end", async () => {
    const calls = [];
    for (let i = 0; i < 5; i += 1) calls.push(await world());
    closeTakes = 4_000;
    const endedAt: number[] = [];
    let left = 5;
    for (let tick = 0; tick <= 120 && left > 0; tick += 3) {
      if (tick * 1000 < now) continue; // the timer skips a tick while a pass runs
      await at(tick);
      const live = (await db.pool.query("SELECT 1 FROM calls WHERE state = 'accepted'")).rowCount!;
      for (; left > live; left -= 1) endedAt.push(tick);
    }
    console.log(`slow clean-up of 4 s: ended at ${endedAt.join(", ")} s; codes ${codes.join(",") || "none"}`);
    expect(left).toBe(0);
  });
});
