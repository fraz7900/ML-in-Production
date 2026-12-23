import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { reconcileAcceptedCalls } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { createLogging } from "./logging.js";
import { PairLockScenario, type Role, type User } from "./pair-lock-harness.js";
import { drainDetached, processInboxEvent } from "./rooms/join-check.js";
import type { Media } from "./rooms/media.js";
import { createOccupancy, startOccupancy, type Occupancy } from "./rooms/occupancy.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";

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

  it.each(["friend", "practice"] as const)("%s call, nobody there: alive at 29 s, ended at 30 s, both free", async (kind) => {
    const call = kind === "friend" ? await world() : await practice();
    lk.state.closeFails = true;
    await passes(0, 9, 18, 27, 29);
    expect(await stateOf(call.id)).toBe("accepted");
    await at(30);
    const { rows } = await db.pool.query("SELECT state, end_kind, ended_at FROM calls WHERE id = $1", [call.id]);
    expect(rows[0]).toMatchObject({ state: "ended", end_kind: kind === "friend" ? null : "lost" });
    if (kind === "practice") expect(rows[0].ended_at).toBeInstanceOf(Date);
    expect(await rowsOf("room_cleanup", call.id)).toBe(1);
    expect((await db.pool.query(`SELECT 1 FROM calls WHERE state IN ('ringing','accepted')
      AND (caller = ANY($1) OR callee = ANY($1))`, [[call.caller, call.callee]])).rowCount).toBe(0);
  });

  // What counts was all seen: from the arrival of the first short answer to the asking of the last question.
  const answering = (milliseconds: number) => { lk.state.onAsk = async () => { now += milliseconds; }; };

  it("answers of 20 ms: ended with the 11th look, not the 10th", async () => {
    const w = await world();
    answering(20);
    await passes(0, 3, 6, 9, 12, 15, 18, 21, 24, 27);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(30);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("the limit has 250 ms of tolerance and no more", async () => {
    const w = await world();
    await passes(0, 9, 18, 27, 29.749);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(29.75);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("an answer that takes 2 s does not count its own delay: the next look ends the call", async () => {
    const w = await world();
    answering(20);
    await passes(0, 3, 6, 9, 12, 15, 18, 21, 24);
    answering(2_000);
    await at(28); // answered at 30 s, but asked at 28 s
    expect(await stateOf(w.id)).toBe("accepted");
    answering(20);
    await at(31);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("a slow first answer is counted from its arrival", async () => {
    const w = await world();
    answering(2_000);
    await at(0); // arrives at 2 s
    answering(0);
    await passes(3, 12, 21, 30, 31.749);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(31.75);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it.each(["friend", "practice"] as const)("%s call past its deadline is left to the deadline's own rule", async (kind) => {
    const call = kind === "friend" ? await world() : await practice();
    await passes(0, 9, 18, 27);
    await db.pool.query(kind === "friend"
      ? `UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
          accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '3 hours'
          WHERE id = $1`
      : "UPDATE calls SET planned_end_at = clock_timestamp() - interval '1 second' WHERE id = $1", [call.id]);
    await at(30);
    expect(await stateOf(call.id)).toBe("accepted");
    await reconcileAcceptedCalls(services());
    const { rows } = await db.pool.query("SELECT state, end_kind FROM calls WHERE id = $1", [call.id]);
    expect(rows[0]).toEqual({ state: "ended", end_kind: kind === "friend" ? null : "time_up" });
  });

  it("a failed pass is logged at most once a minute while it lasts, and once when it is over", async () => {
    await world();
    lk.state.down = true;
    for (let second = 0; second <= 150; second += 3) await expect(at(second)).rejects.toThrow();
    expect(codes).toEqual(Array(3).fill("call_occupancy_failed"));
    lk.state.down = false;
    await passes(153, 156);
    expect(codes).toEqual([...Array(3).fill("call_occupancy_failed"), "call_occupancy_recovered"]);
  });

  it("failing and working in turn logs no more than one failure a minute", async () => {
    lk.present.set((await world()).id, ["a", "b"]);
    for (let second = 0; second < 60; second += 6) {
      lk.state.down = true;
      await expect(at(second)).rejects.toThrow();
      lk.state.down = false;
      await at(second + 3);
    }
    expect(codes).toEqual(["call_occupancy_failed", "call_occupancy_recovered"]);
  });

  it("slow passes are logged at most once a minute while they last, and once when they are over", async () => {
    const w = await world();
    lk.present.set(w.id, ["a", "b"]);
    answering(10_001);
    await passes(0, 20, 40, 60, 80); // they end 10 s later
    expect(codes).toEqual(Array(2).fill("call_occupancy_slow"));
    answering(0);
    await passes(100, 103);
    expect(codes).toEqual([...Array(2).fill("call_occupancy_slow"), "call_occupancy_slow_over"]);
  });

  it("the log keeps the four fixed codes", () => {
    const lines: string[] = [];
    const logging = createLogging((line) => lines.push(line));
    const all = ["call_occupancy_failed", "call_occupancy_recovered", "call_occupancy_slow", "call_occupancy_slow_over"] as const;
    all.forEach((code) => logging.warnOccupancy(code));
    expect(lines.map((line) => (JSON.parse(line) as { error: string }).error)).toEqual([...all]);
  });

  it("two people for an hour are never ended; one identity listed twice is one person", async () => {
    const pair = await world();
    const twice = await world();
    lk.present.set(pair.id, ["a", "b"]);
    lk.present.set(twice.id, ["a", "a"]);
    for (let second = 0; second <= 3600; second += 10) await at(second);
    expect(await stateOf(pair.id)).toBe("accepted");
    expect(await stateOf(twice.id)).toBe("ended");
  }, 30_000);

  it("the first arrival starts the 30 s again: A at 20 s is alive at 49 s and ended at 50 s", async () => {
    const w = await world();
    await passes(0, 9, 18);
    lk.present.set(w.id, ["a"]);
    await passes(20, 29, 38, 47, 49);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(50);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("a person who leaves and returns starts no new 30 s", async () => {
    const w = await world();
    lk.present.set(w.id, ["a"]);
    await passes(0, 9);
    lk.present.set(w.id, []);
    await passes(12, 18);
    lk.present.set(w.id, ["a"]);
    await passes(21, 27);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(30);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("two people delete the count: after one drops, 30 s more", async () => {
    const w = await world();
    lk.present.set(w.id, ["a"]);
    await passes(0, 9, 18, 27);
    lk.present.set(w.id, ["a", "b"]);
    await at(29);
    lk.present.set(w.id, ["a"]);
    await passes(32, 41, 50, 59, 61);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(62);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("one failed look changes nothing", async () => {
    const w = await world();
    await passes(0, 9);
    lk.failing.add(w.id);
    await expect(at(12)).rejects.toThrow();
    lk.failing.clear();
    await passes(18, 27);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(30);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("10 s between two looks keeps the wait; 11 s starts it again", async () => {
    const kept = await world();
    await passes(0, 10, 20, 30);
    expect(await stateOf(kept.id)).toBe("ended");
    const restarted = await world();
    await at(100);
    lk.failing.add(restarted.id);
    await expect(at(105)).rejects.toThrow();
    lk.failing.clear();
    await passes(111, 120, 129, 138, 140);
    expect(await stateOf(restarted.id)).toBe("accepted");
    await at(141);
    expect(await stateOf(restarted.id)).toBe("ended");
  });

  it("an hour of errors, of any kind, ends nothing", async () => {
    const unreachable = await world();
    const unlisted = await world();
    lk.failing.add(unreachable.id);
    lk.rooms.delete(unlisted.id);
    lk.present.set(unlisted.id, ["a"]);
    // Every 9 s: looks far enough apart to start the wait again would prove nothing.
    for (let second = 0; second <= 3600; second += 9) await expect(at(second)).rejects.toThrow();
    lk.state.down = true;
    for (let second = 3601; second <= 3700; second += 9) await expect(at(second)).rejects.toThrow();
    expect([await stateOf(unreachable.id), await stateOf(unlisted.id)]).toEqual(["accepted", "accepted"]);
  }, 30_000);

  it("two rooms of one name are no answer", async () => {
    const w = await world();
    const media: Media = { ...lk.media, rooms: async (names) => {
      const found = await lk.media.rooms(names);
      return [...found, ...found];
    } };
    for (const second of [0, 9, 18, 27, 36]) {
      now = second * 1000;
      await expect(occupancy.pass({ ...services(), media }, clock)).rejects.toThrow();
    }
    expect(await stateOf(w.id)).toBe("accepted");
  });

  it("a new room and a new loop object each start the wait again", async () => {
    const w = await world();
    await passes(0, 9, 18);
    await db.pool.query("UPDATE calls SET room_sid = 'RM_next' WHERE id = $1", [w.id]);
    await passes(27, 36, 45, 54, 56);
    expect(await stateOf(w.id)).toBe("accepted");
    occupancy = createOccupancy();
    await passes(57, 66, 75, 84, 86);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(87);
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("LiveKit down until the deadline: ended by the deadline, the clean-up record kept", async () => {
    const w = await world();
    lk.state.down = true;
    for (const second of [0, 9, 18, 27, 36]) await expect(at(second)).rejects.toThrow();
    expect(await stateOf(w.id)).toBe("accepted");
    await db.pool.query(`UPDATE calls SET created_at = clock_timestamp() - interval '4 hours',
      accepted_at = clock_timestamp() - interval '4 hours', ring_expires_at = clock_timestamp() - interval '3 hours'
      WHERE id = $1`, [w.id]);
    await reconcileAcceptedCalls(services());
    expect(await stateOf(w.id)).toBe("ended");
    expect(await rowsOf("room_cleanup", w.id)).toBe(1);
  });

  it("an uncertain create is ended and its provisioning record kept", async () => {
    const w = await world();
    lk.rooms.delete(w.id);
    lk.state.closeFails = true;
    await db.pool.query("UPDATE calls SET room_ready_at = NULL, room_sid = NULL, room_nonce = NULL WHERE id = $1", [w.id]);
    await db.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'accept', 'ambiguous')",
      [w.id, `room_${randomUUID()}`]);
    await passes(0, 9, 18, 27, 30);
    expect(await stateOf(w.id)).toBe("ended");
    expect(await rowsOf("room_provisioning", w.id)).toBe(1);
  });

  it("holds at most one connection, none while asking, and asks eight calls at a time", async () => {
    for (let i = 0; i < 12; i++) await world();
    let held = 0;
    let most = 0;
    const acquired = () => { held += 1; most = Math.max(most, held); };
    const released = () => { held -= 1; };
    const heldWhileAsking: number[] = [];
    let asking = 0;
    let mostAsking = 0;
    lk.state.onAsk = async () => {
      asking += 1;
      mostAsking = Math.max(mostAsking, asking);
      heldWhileAsking.push(db.pool.totalCount - db.pool.idleCount);
      await new Promise((resolve) => setImmediate(resolve));
      asking -= 1;
    };
    db.pool.on("acquire", acquired);
    db.pool.on("release", released);
    try {
      await passes(0, 9, 18, 27, 30);
    } finally {
      db.pool.off("acquire", acquired);
      db.pool.off("release", released);
    }
    expect((await db.pool.query("SELECT 1 FROM calls WHERE state = 'accepted'")).rowCount).toBe(0);
    expect(mostAsking).toBe(8);
    expect(heldWhileAsking.every((count) => count === 0)).toBe(true);
    expect(most).toBe(1);
  });

  it("a pass of more than 10 s ends nothing, warns once, and every wait starts again", async () => {
    const w = await world();
    await passes(0, 9, 18, 27);
    lk.state.onAsk = async () => { now += 10_001; };
    await at(30);
    expect(await stateOf(w.id)).toBe("accepted");
    expect(codes).toEqual(["call_occupancy_slow"]);
    lk.state.onAsk = async () => undefined;
    await passes(41, 50, 59, 68, 70);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(71);
    expect(await stateOf(w.id)).toBe("ended");
    expect(codes).toEqual(["call_occupancy_slow", "call_occupancy_slow_over"]);
  });

  // The check for a slow pass runs before an end, not during one (F-T-041-863).
  it("an end that was right can be followed by the slow warning", async () => {
    const w = await world();
    await passes(0, 9, 18, 27);
    const close = lk.media.close;
    lk.media.close = async (...args) => { now += 10_001; await close(...args); };
    await at(30);
    expect({ state: await stateOf(w.id), codes }).toEqual({ state: "ended", codes: ["call_occupancy_slow"] });
  });

  it("a slow pass breaks the count also of a call that answered late in it", async () => {
    const w = await world();
    const other = await world();
    lk.present.set(other.id, ["a", "b"]);
    await passes(0, 9, 18, 27);
    const rooms = lk.media.rooms;
    lk.media.rooms = async (names) => { now += 5_000; return rooms(names); };
    lk.state.onAsk = async (id) => {
      if (id !== other.id) return;
      await new Promise((resolve) => setImmediate(resolve));
      now += 6_000;
    };
    await at(30); // w answers at 35 s, the pass ends at 41 s
    lk.media.rooms = rooms;
    lk.state.onAsk = async () => undefined;
    await at(41.5); // only 6.5 s after w's last look
    expect(await stateOf(w.id)).toBe("accepted");
  });

  // F-T-041-842: LiveKit may have read the room right after the question, so that is how old the picture is.
  it("an end does not rest on a picture of the room that was asked for more than 3 s ago", async () => {
    const w = await world();
    const [a, b] = [w.identity.caller, w.identity.callee];
    lk.present.set(w.id, [a]);
    await passes(0, 9, 18, 27);
    const other = await world();
    lk.present.set(other.id, ["x", "y"]);
    // B is in just after LiveKit read the room, and B's webhook is lost. The end starts 4.8 s after the question.
    lk.state.onAnswer = async (id) => {
      if (id === w.id) { lk.present.set(w.id, [a, b]); now += 1_900; return; }
      await new Promise((resolve) => setTimeout(resolve, 20));
      now += 2_900;
    };
    await at(30);
    expect(now).toBe(34_800);
    expect(await stateOf(w.id)).toBe("accepted");
  });

  // The age counts from the question: asked first, this call's picture would be too old in every pass.
  it("asks a call that may be due last, so other rooms' slow answers do not keep it open for good", async () => {
    const w = await world();
    for (const other of [await world(), await world()]) lk.present.set(other.id, ["x", "y"]);
    lk.state.onAsk = async (id) => { if (id !== w.id) now += 1_900; };
    await passes(0, 9, 18, 27, 36);
    expect(await stateOf(w.id)).toBe("ended");
  });

  // F-T-041-846: a state is about LiveKit's answers, so a pass that asked nothing says nothing.
  it("a pass without accepted calls changes neither state", async () => {
    const w = await world();
    lk.state.down = true;
    await expect(at(0)).rejects.toThrow();
    await db.pool.query("UPDATE calls SET state = 'ended' WHERE id = $1", [w.id]);
    await at(3); // LiveKit is still down
    expect(codes).toEqual(["call_occupancy_failed"]);
    lk.state.down = false;
    const next = await world();
    lk.present.set(next.id, ["a", "b"]);
    lk.state.onAsk = async () => { now += 10_001; };
    await at(100);
    await db.pool.query("UPDATE calls SET state = 'ended' WHERE id = $1", [next.id]);
    await at(200);
    expect(codes).toEqual(["call_occupancy_failed", "call_occupancy_recovered", "call_occupancy_slow"]);
  });

  // F-T-041-844: what closing has not started yet, it does not start.
  it("closing starts no new end", async () => {
    const calls = [await world(), await world()];
    await passes(0, 9, 18, 27);
    const closing = new AbortController();
    const close = lk.media.close;
    lk.media.close = async (...args) => { closing.abort(); await close(...args); };
    now = 30_000;
    await occupancy.pass(services(), clock, closing.signal);
    const states = await Promise.all(calls.map((call) => stateOf(call.id)));
    expect(states.sort()).toEqual(["accepted", "ended"]);
  });

  // F-T-041-861: being alone begins anew with each person's first arrival, also when no answer ever shows them.
  describe("somebody new to the call, whom no answer shows", () => {
    it.each(["B has left", "B stays", "one look shows B"] as const)("allowed at 21.1 s, two looks after it, %s: lives at 30", async (mode) => {
      const w = await world();
      const [a, b] = [w.identity.caller, w.identity.callee];
      lk.present.set(w.id, [a]);
      await passes(0, 3, 6, 9, 12, 15, 18, 21);
      now = 21_100;
      enters(w, b);
      await allowed(w, b);
      if (mode === "one look shows B") { await failedLooks(w.id, 24); await at(27); }
      else await failedLooks(w.id, 24, 27);
      if (mode !== "B stays") lk.present.set(w.id, [a]);
      await at(30);
      expect(await stateOf(w.id)).toBe("accepted");
      if (mode === "B stays") return;
      await passes(39, 48, 57); // a new wait, from the answer at 30
      expect(await stateOf(w.id)).toBe("accepted");
      await at(60);
      expect(await stateOf(w.id)).toBe("ended");
    });

    // LiveKit read the room just before B was in: that answer is older than the arrival, and no wait starts with it.
    it.each(["a later question", "the call's very first question", "the first question about a new room"] as const)(
      "allowed while %s is on its way: the wait starts with a later answer", async (question) => {
        const w = await world();
        const [a, b] = [w.identity.caller, w.identity.callee];
        let room = w;
        lk.present.set(w.id, [a]);
        if (question === "a later question") await passes(-18, -9);
        if (question === "the first question about a new room") {
          lk.present.set(w.id, [a, b]);
          await passes(-9);
          lk.present.set(w.id, [a]);
          room = { ...w, sid: "RM_next" };
          await db.pool.query("UPDATE calls SET room_sid = 'RM_next' WHERE id = $1", [w.id]);
          lk.rooms.set(w.id, { sid: "RM_next", nonce: w.nonce });
        }
        onceAnswering(w.id, async () => { enters(room, b); await allowed(room, b); });
        await at(0);
        await failedLooks(w.id, 3, 6);
        lk.present.set(w.id, [a]);
        await passes(9, 18, 27, 36);
        expect(await stateOf(w.id)).toBe("accepted");
        await at(39);
        expect(await stateOf(w.id)).toBe("ended");
      });

    // 843 stays as it is: a return is no new arrival, however long it was.
    it("a return of somebody seen before does not start the wait again", async () => {
      const w = await world();
      const [a, b] = [w.identity.caller, w.identity.callee];
      lk.present.set(w.id, [a, b]);
      await passes(-3);
      lk.present.set(w.id, [a]);
      await passes(0, 9, 18, 21);
      now = 21_100;
      enters(w, b);
      await allowed(w, b);
      await failedLooks(w.id, 24, 27);
      lk.present.set(w.id, [a]);
      await at(30);
      expect(await stateOf(w.id)).toBe("ended");
    });
  });

  // F-T-041-1081: whoever was allowed in before the first look has arrived; coming back later is a return.
  describe("a visit before the first look", () => {
    // LiveKit lets them in, the join check allows it, and they are gone again.
    const visit = async (w: World, identities: string[]) => {
      for (const identity of identities) { enters(w, identity); await allowed(w, identity); }
      lk.present.set(w.id, []);
    };

    it.each([
      ["one visitor, back once", ["caller"], [28]],
      ["one visitor, back twice", ["caller"], [10, 28]],
      ["two visitors, both back", ["caller", "callee"], [28]],
    ] as const)("%s: ended at 30", async (_, roles, returns: readonly number[]) => {
      const w = await world();
      const people = roles.map((role) => w.identity[role]);
      await visit(w, people);
      for (const second of [0, 9, 18, 27]) {
        await at(second);
        if (!returns.includes(second + 1)) continue;
        now = (second + 1) * 1000;
        await visit(w, people);
      }
      await at(30);
      expect(await stateOf(w.id)).toBe("ended");
    });

    it("by the person who stays: their next join starts nothing, ended at 30", async () => {
      const w = await world();
      enters(w, w.identity.caller);
      await allowed(w, w.identity.caller);
      await passes(0, 9, 18, 27);
      now = 28_000;
      await allowed(w, w.identity.caller);
      await at(30);
      expect(await stateOf(w.id)).toBe("ended");
    });

    it("a first arrival after the first look still begins the 30 s anew", async () => {
      const w = await world();
      await visit(w, [w.identity.caller]);
      await passes(0, 9, 18);
      now = 21_000;
      await visit(w, [w.identity.callee]);
      await passes(27, 30, 39, 48, 54);
      expect(await stateOf(w.id)).toBe("accepted");
      await at(57);
      expect(await stateOf(w.id)).toBe("ended");
    });
  });

  // F-T-041-881: a count that no answer has carried for 10 s is none, and the longest wait is asked last.
  const hangsAfterwards = (spared: string) => {
    lk.state.onAsk = async (id) => {
      if (id === spared) return;
      now += 1_900;
      throw new Error("timeout");
    };
  };

  it("rooms that had one person and then hang do not keep an empty call open", async () => {
    const w = await world();
    for (const stuck of [await world(), await world()]) lk.present.set(stuck.id, ["x"]);
    await passes(0, 3);
    hangsAfterwards(w.id);
    for (const second of [6, 15, 24, 33]) await expect(at(second)).rejects.toThrow();
    expect(await stateOf(w.id)).toBe("ended");
  });

  // Their frozen waits (29 s) are longer than the live one; only their age (12 s at second 39) puts them first.
  it("a wait that no answer has carried for 10 s is none, however long it was", async () => {
    const stuck = [await world(), await world()];
    stuck.forEach((room) => lk.present.set(room.id, ["x"]));
    const w = await world();
    lk.present.set(w.id, ["a", "b"]);
    await passes(-2, 7);
    lk.present.set(w.id, ["a"]);
    await passes(9, 18, 27);
    hangsAfterwards(w.id);
    for (const second of [33, 39]) await expect(at(second)).rejects.toThrow();
    expect(await stateOf(w.id)).toBe("ended");
  });

  it("a younger wait is asked before an older one, so a young room that hangs does not keep the older one open", async () => {
    const w = await world();
    const young = [await world(), await world()];
    young.forEach((room) => lk.present.set(room.id, ["x", "y"]));
    await passes(0, 9, 18);
    young.forEach((room) => lk.present.set(room.id, ["x"]));
    await passes(27);
    hangsAfterwards(w.id);
    await expect(at(30)).rejects.toThrow();
    expect(await stateOf(w.id)).toBe("ended");
  });

  // F-T-041-882: after a pass of more than 9 s the next starts 12 s after it, so no wait can last.
  it.each([[9_001, ["call_occupancy_slow"]], [9_000, []]])("a pass of %i ms: the warning is %j", async (took, warned) => {
    lk.present.set((await world()).id, ["a", "b"]);
    answering(took);
    await at(0);
    expect(codes).toEqual(warned);
  });

  // F-T-041-841: the answer on its way may miss anybody, also somebody the look before it showed.
  describe("people who are back while the deciding look is on its way", () => {
    let scenario: PairLockScenario;

    beforeEach(() => { scenario = new PairLockScenario(db, {}, lk.media); });

    const joins = async (w: World, identities: string[]) => {
      for (const identity of identities) { enters(w, identity); await allowed(w, identity); }
    };

    // A and B talked; from second 3 on fewer than two are there, so the look at second 33 decides.
    const before = async (who: "A" | "B" | "both") => {
      const w = await world();
      const [a, b] = [w.identity.caller, w.identity.callee];
      lk.present.set(w.id, [a, b]);
      await at(0);
      lk.present.set(w.id, who === "both" ? [] : [a]);
      await passes(3, 6, 9, 12, 15, 18, 21, 24, 27, 30);
      // For A's return the two changed places first: A dropped, B is back and was allowed before the question.
      if (who === "A") { lk.present.set(w.id, []); await joins(w, [b]); }
      return { w, back: who === "A" ? [a] : who === "B" ? [b] : [a, b] };
    };

    const moments = {
      "before the question": async (w: World, back: string[]) => {
        await joins(w, back);
        await at(33);
      },
      "between the question and the answer": async (w: World, back: string[]) => {
        onceAnswering(w.id, () => joins(w, back));
        await at(33);
      },
      "between the answer and the lock": async (w: World, back: string[]) => {
        const other = await world();
        lk.present.set(other.id, ["x", "y"]);
        onceAnswering(other.id, async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          await joins(w, back);
        });
        await at(33);
      },
      "while the lock is awaited": async (w: World, back: string[]) => {
        const [holder, loop] = [scenario.role("holder"), scenario.role("loop")];
        const held = await scenario.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]]]);
        let behind = holder;
        const decisions = [];
        for (const [index, identity] of back.entries()) {
          const role = scenario.role(`join${index}`);
          const ahead = behind;
          decisions.push(await scenario.park(role, () => allowed(w, identity, services(role.pool)), ahead));
          behind = role;
        }
        now = 33_000;
        const pass = await scenario.park(loop, () => occupancy.pass(services(loop.pool), clock), behind);
        for (const identity of back) enters(w, identity);
        await held.release();
        await Promise.all(decisions.map((decision) => decision.promise));
        await pass.promise;
      },
    };

    const cases = Object.keys(moments).flatMap((moment) =>
      (["A", "B", "both"] as const).map((who) => [who, moment as keyof typeof moments] as const));

    it.each(cases)("%s back %s: the call lives", async (who, moment) => {
      try {
        const { w, back } = await before(who);
        expect(await stateOf(w.id)).toBe("accepted");
        await moments[moment](w, back);
        expect(lk.present.get(w.id)).toHaveLength(2);
        expect(await stateOf(w.id)).toBe("accepted");
      } finally {
        await scenario.finish();
      }
    }, 15_000);
  });

  describe("after the last wait (parked behind a lock)", () => {
    let scenario: PairLockScenario;

    beforeEach(() => { scenario = new PairLockScenario(db, {}, lk.media); });

    // The call is due at second 30. The pass is parked behind the holder's row lock while `meanwhile` commits.
    const parkedAtThirty = async (meanwhile: string | null, later = 0) => {
      const w = await world();
      await passes(0, 9, 18, 27);
      const [loop, holder] = [scenario.role("loop"), scenario.role("holder")];
      const client = await holder.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]);
        now = 30_000;
        const pass = await scenario.park(loop, () => occupancy.pass(services(loop.pool), clock), holder);
        if (meanwhile) await client.query(meanwhile, [w.id]);
        now += later;
        await client.query("COMMIT");
        await pass.promise;
      } finally {
        client.release();
        await scenario.finish();
      }
      return { w, state: await stateOf(w.id), cleanups: await rowsOf("room_cleanup", w.id) };
    };

    it("ends the call when nothing changed (also 3 s later)", async () => {
      expect((await parkedAtThirty(null)).state).toBe("ended");
    });

    it("ends the call when only a token was issued", async () => {
      expect((await parkedAtThirty("UPDATE calls SET latest_token_exp_at = clock_timestamp() WHERE id = $1", 3_000)).state)
        .toBe("ended");
    });

    it("does not end it after a hang-up", async () => {
      expect((await parkedAtThirty("UPDATE calls SET state = 'ended' WHERE id = $1")).cleanups).toBe(0);
    });

    it("does not end it after a new room", async () => {
      expect((await parkedAtThirty("UPDATE calls SET room_sid = 'RM_next' WHERE id = $1")).state).toBe("accepted");
    });

    it("does not end it when the last look is more than 3 s old", async () => {
      expect((await parkedAtThirty(null, 3_001)).state).toBe("accepted");
    });

    it("leaves the call to the next look when the row stays locked for 2 s", async () => {
      const w = await world();
      await passes(0, 9, 18, 27);
      const [loop, holder] = [scenario.role("loop"), scenario.role("holder")];
      const held = await scenario.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]]]);
      try {
        now = 30_000;
        await expect(occupancy.pass(services(loop.pool), clock)).rejects.toMatchObject({ code: "55P03" });
        await held.release();
        expect(await stateOf(w.id)).toBe("accepted");
        await at(33);
        expect(await stateOf(w.id)).toBe("ended");
      } finally {
        await scenario.finish();
      }
    }, 15_000);

    // F-T-041-844: an end that only waits for the row has not started yet.
    it("does not end it when the server began to close during the lock wait", async () => {
      const w = await world();
      await passes(0, 9, 18, 27);
      const [loop, holder] = [scenario.role("loop"), scenario.role("holder")];
      const held = await scenario.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]]]);
      const closing = new AbortController();
      try {
        now = 30_000;
        const pass = await scenario.park(loop, () => occupancy.pass(services(loop.pool), clock, closing.signal), holder);
        closing.abort();
        await held.release();
        await pass.promise;
        expect(await stateOf(w.id)).toBe("accepted");
      } finally {
        await scenario.finish();
      }
    });

    // F-T-041-846: a hang-up or a join check holding the row says nothing about LiveKit.
    it("a row that stayed locked is not logged as a failed pass", async () => {
      const w = await world();
      await passes(0, 9, 18, 27);
      const [loop, holder] = [scenario.role("loop"), scenario.role("holder")];
      await scenario.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [w.id]]]);
      try {
        now = 30_000;
        await expect(occupancy.pass(services(loop.pool), clock)).rejects.toMatchObject({ code: "55P03" });
        expect(codes).toEqual([]);
      } finally {
        await scenario.finish();
      }
    }, 15_000);

    // The join holds the call row and waits for the consents; the pass queues behind the join.
    const joinWhileDue = async (identity: (w: World) => string, hooked: boolean) => {
      const w = await world();
      // The callee was there before, so this join is a return: only the mark can delay the end.
      lk.present.set(w.id, [w.identity.caller, w.identity.callee]);
      await passes(-3);
      lk.present.set(w.id, [w.identity.caller]);
      await passes(0, 9, 18, 27);
      const [join, loop, holder] = [scenario.role("join"), scenario.role("loop"), scenario.role("holder")];
      const event = await insertJoin(db.pool, w, { identity: identity(w) });
      const joining = { ...services(join.pool), ...(hooked ? {} : { occupancy: undefined }) } as Services;
      const held = await scenario.hold(holder, ["LOCK TABLE consents IN ACCESS EXCLUSIVE MODE"]);
      try {
        now = 30_000;
        const decision = await scenario.park(join, () => processInboxEvent(joining, event.id), holder);
        const pass = await scenario.park(loop, () => occupancy.pass(services(loop.pool), clock), join);
        await held.release();
        expect(await decision.promise).toBe("allowed");
        await pass.promise;
        await drainDetached(joining);
      } finally {
        await scenario.finish();
      }
      return w;
    };

    it("does not end it when the other person's join was just allowed", async () => {
      const w = await joinWhileDue((world_) => world_.identity.callee, true);
      expect(await stateOf(w.id)).toBe("accepted");
      await at(33);
      expect(await stateOf(w.id)).toBe("ended");
    });

    it("the hook is what delays it: without it, or for somebody the look showed, the call ends", async () => {
      expect(await stateOf((await joinWhileDue((world_) => world_.identity.callee, false)).id)).toBe("ended");
      expect(await stateOf((await joinWhileDue((world_) => world_.identity.caller, true)).id)).toBe("ended");
    });

    it("keeps a join that was allowed while LiveKit was being asked", async () => {
      const w = await world();
      lk.present.set(w.id, ["a", "b"]); // "b" was there before, so only the mark can delay the end
      await passes(-3);
      lk.present.set(w.id, ["a"]);
      await passes(0, 9, 18, 27);
      lk.state.onAsk = async (id) => { occupancy.arrived(id, "b"); };
      await at(30);
      expect(await stateOf(w.id)).toBe("accepted");
    });
  });

  describe("with real calls and tokens", () => {
    let scenario: PairLockScenario;
    let setup: Role;

    beforeEach(() => {
      scenario = new PairLockScenario(db, {}, lk.media);
      setup = scenario.role("setup");
    });

    const acceptedCall = async () => {
      const [a, b] = await scenario.users(2) as [User, User];
      const friendshipId = await scenario.callEnabled(a, b);
      const created = await scenario.send(setup, "POST", "/v1/calls", a, { friendshipId });
      const id = created.json<{ id: string }>().id;
      await scenario.send(setup, "POST", `/v1/calls/${id}/actions`, b, { callId: id, action: "accept" });
      return { id, b, token: () => scenario.send(setup, "POST", `/v1/calls/${id}/token`, b) };
    };

    it("A alone from second 2, B asks for a token at 5, 12, 20 and 29 s: ended by second 38", async () => {
      try {
        const call = await acceptedCall();
        const asks = [5, 12, 20, 29];
        for (let second = 0; second <= 36; second += 3) {
          if (second === 3) lk.present.set(call.id, ["a"]);
          while (asks.length && asks[0]! <= second) {
            asks.shift();
            expect((await call.token()).statusCode).toBe(200);
          }
          await at(second);
          if (second <= 30) expect(await stateOf(call.id)).toBe("accepted");
        }
        expect(await stateOf(call.id)).toBe("ended");
      } finally {
        await scenario.finish();
      }
    });

    it("after the loop ended it, a valid token's join is denied and removed and a new token is 403", async () => {
      try {
        const call = await acceptedCall();
        const room = lk.rooms.get(call.id)!;
        expect((await call.token()).statusCode).toBe(200);
        lk.state.closeFails = true;
        await passes(0, 9, 18, 27, 30);
        expect(await stateOf(call.id)).toBe("ended");
        const identity = (await db.pool.query<{ identity: string }>(
          "SELECT identity FROM call_participants WHERE call_id = $1 AND account_id = $2", [call.id, call.b.accountId])).rows[0]!.identity;
        lk.present.set(call.id, [identity]);
        const participantSid = `PA_${identity}`;
        const eventId = `EV_${randomUUID()}`;
        await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
          VALUES ($1, 'participant_joined', $2, $3, $4, $5, $6)`,
        [eventId, Math.floor(Date.now() / 1000), call.id, room.sid, identity, participantSid]);
        expect(await processInboxEvent(services(), eventId)).toBe("denied");
        await drainDetached(services());
        expect(lk.removed).toContain(identity);
        expect((await call.token()).statusCode).toBe(403);
      } finally {
        await scenario.finish();
      }
    });
  });
});

describe("occupancy timer", () => {
  // Stand-ins only: no database is needed to see what is asked, and when.
  const standIn = (ids: string[], participants: Media["participants"]) => ({
    pool: { query: async () => ({ rows: ids.map((id) => ({ id, room_sid: `RM_${id}` })) }) },
    media: { rooms: async () => ids.map((name) => ({ name, sid: `RM_${name}`, metadata: "" })), participants },
    warnOccupancy: () => undefined,
  }) as unknown as Services;

  // F-T-041-846: only a locked row is quiet, also when it is the first thing that went wrong.
  it("logs a failed end behind a locked row", async () => {
    const errors = [Object.assign(new Error("lock"), { code: "55P03" }), new Error("no database")];
    const codes: string[] = [];
    const services = standIn(["c", "other"], async () => []);
    services.pool.connect = (async () => { throw errors.shift(); }) as never;
    services.warnOccupancy = (code) => { codes.push(code); };
    const occupancy = createOccupancy();
    for (const second of [0, 9, 18, 27]) await occupancy.pass(services, () => second * 1000);
    await expect(occupancy.pass(services, () => 30_000)).rejects.toThrow("no database");
    expect(codes).toEqual(["call_occupancy_failed"]);
  });

  // F-T-041-845: what the loop remembers of a call goes with the call, or it would grow for as long as the server runs.
  it("forgets a call that is no longer accepted", async () => {
    const ids = ["c", "other"];
    let ends = 0;
    const services = standIn(ids, async (id) =>
      (id === "c" ? ["a"] : ["a", "b"]).map((identity) => ({ identity, sid: identity })));
    services.pool.connect = (async () => { ends += 1; throw new Error("no database"); }) as never;
    const occupancy = createOccupancy();
    const passes = async (...seconds: number[]) => {
      for (const second of seconds) await occupancy.pass(services, () => second * 1000);
    };
    await passes(0, 9, 18, 27);
    ids.shift();
    await passes(30);
    ids.unshift("c");
    await passes(33); // 33 s after its first short answer, if that were still remembered
    expect(ends).toBe(0);
  });

  // F-T-041-1081: what arrived before the first look is kept only as long as the call is live.
  it.each([
    ["before a read that does not have the call: forgotten", false, 0],
    ["while that read is under way, so the call may be newer than it: kept", true, 1],
  ])("an arrival %s", async (_, duringRead, expected) => {
    const ids: string[] = [];
    let ends = 0;
    const occupancy = createOccupancy();
    const services = standIn(ids, async () => []);
    services.pool.connect = (async () => { ends += 1; throw new Error("no database"); }) as never;
    const query = services.pool.query as unknown as () => Promise<unknown>;
    const passes = async (...seconds: number[]) => {
      for (const second of seconds) await occupancy.pass(services, () => second * 1000);
    };
    if (duringRead) services.pool.query = (async () => { occupancy.arrived("c", "a"); return query(); }) as never;
    else occupancy.arrived("c", "a");
    await passes(0);
    services.pool.query = query as never;
    ids.push("c");
    await passes(3, 12, 21, 30);
    occupancy.arrived("c", "a"); // a return if it was kept, else a first arrival that starts the wait again
    await passes(33).catch(() => undefined);
    expect(ends).toBe(expected);
  });

  // F-T-041-844
  it("once closing, a pass puts no further question, starts no second end and logs nothing", async () => {
    let [questions, ends, down] = [0, 0, true];
    let closing = new AbortController();
    let closeOn: "read" | "answer" | "end" = "end";
    const codes: string[] = [];
    const services = standIn(["c", "other"], async () => {
      if (down) throw new Error("LiveKit unreachable");
      if (closeOn === "answer") { await null; closing.abort(); } // both questions are on their way
      return [];
    });
    const query = services.pool.query as unknown as () => Promise<unknown>;
    services.pool.query = (async () => { if (closeOn === "read") closing.abort(); return query(); }) as never;
    services.pool.connect = (async () => { ends += 1; closing.abort(); throw new Error("no database"); }) as never;
    const rooms = services.media.rooms;
    services.media.rooms = async (names) => { questions += 1; return rooms(names); };
    services.warnOccupancy = (code) => { codes.push(code); };
    const occupancy = createOccupancy();
    const at = (seconds: number) => occupancy.pass(services, () => seconds * 1000, closing.signal);
    await expect(at(0)).rejects.toThrow();
    down = false;
    closeOn = "answer";
    await at(3); // cut short: nothing says that LiveKit is back
    closing = new AbortController();
    closeOn = "read";
    await at(6);
    expect({ questions, codes }).toEqual({ questions: 2, codes: ["call_occupancy_failed"] });
    closeOn = "end";
    for (const second of [12, 21, 30, 33]) {
      closing = new AbortController();
      await at(second).catch(() => undefined);
    }
    expect(ends).toBe(1); // both calls were due at second 33
  });

  // F-T-041-844
  it("closing with 48 hanging rooms asks no more and waits only for the eight answers on their way", async () => {
    vi.useFakeTimers();
    try {
      let asked = 0;
      const hanging = () => new Promise<never>((_, reject) => {
        asked += 1;
        setTimeout(() => reject(new Error("timeout")), 2_000);
      });
      const loop = startOccupancy(standIn(Array.from({ length: 48 }, (_, i) => `h${i}`), hanging), createOccupancy());
      await vi.advanceTimersByTimeAsync(3_010);
      let closed = false;
      const closing = loop.close().then(() => { closed = true; });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(closed).toBe(false); // F-T-041-845: what is on its way is awaited
      await vi.advanceTimersByTimeAsync(1_000);
      expect({ closed, asked }).toEqual({ closed: true, asked: 8 });
      await vi.advanceTimersByTimeAsync(60_000);
      await closing;
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks every 3 s and never runs two passes at once", async () => {
    vi.useFakeTimers();
    try {
      const releases: Array<() => void> = [];
      let started = 0;
      const occupancy: Occupancy = {
        arrived: () => undefined,
        pass: () => new Promise<void>((resolve) => { started += 1; releases.push(resolve); }),
      };
      const loop = startOccupancy({} as Services, occupancy);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(started).toBe(1);
      releases.shift()!();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(started).toBe(2);
      releases.shift()!();
      await loop.close();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(started).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
