import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { reconcileAcceptedCalls } from "./calls/routes.js";
import { readConfig } from "./config.js";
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
  const state = { down: false, closeFails: false, onAsk: (async () => undefined) as (id: string) => Promise<void> };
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
      return (present.get(id) ?? []).map((identity) => ({ identity, sid: `PA_${identity}` }));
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
  let slow: number;
  let now: number;

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);
  beforeEach(async () => {
    await db.pool.query("TRUNCATE calls, livekit_inbox CASCADE");
    lk = fakeLiveKit();
    occupancy = createOccupancy();
    slow = 0;
    now = 0;
  });

  const services = (pool = db.pool): Services => ({
    pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media: lk.media,
    warnRoomCleanup: () => undefined, warnOccupancySlow: () => { slow += 1; }, occupancy,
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
    for (let second = 0; second <= 3600; second += 30) await expect(at(second)).rejects.toThrow();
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
    expect(slow).toBe(1);
    lk.state.onAsk = async () => undefined;
    await passes(41, 50, 59, 68, 70);
    expect(await stateOf(w.id)).toBe("accepted");
    await at(71);
    expect(await stateOf(w.id)).toBe("ended");
    expect(slow).toBe(1);
    const lines: string[] = [];
    createLogging((line) => lines.push(line)).warnOccupancySlow();
    expect(lines.join("")).toContain("call_occupancy_slow");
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

    // The join holds the call row and waits for the consents; the pass queues behind the join.
    const joinWhileDue = async (identity: (w: World) => string, hooked: boolean) => {
      const w = await world();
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

  it("the app starts the loop when the flag is on", async () => {
    const w = await world();
    const app = buildApp({ config: { ...db.config, CALL_OCCUPANCY_ENABLED: true }, pool: db.pool, redisPrefix: db.redisPrefix,
      media: lk.media, maintenance: true });
    try {
      await app.ready();
      await vi.waitFor(() => expect(lk.asked).toContain(w.id), { timeout: 2_000 });
    } finally {
      await app.close();
    }
  }, 15_000);
});

describe("occupancy timer", () => {
  it("asks every 3 s and never runs two passes at once", async () => {
    vi.useFakeTimers();
    try {
      const releases: Array<() => void> = [];
      let started = 0;
      const occupancy: Occupancy = {
        arrived: () => undefined,
        pass: () => new Promise<void>((resolve) => { started += 1; releases.push(resolve); }),
      };
      const loop = startOccupancy({} as Services, occupancy, () => undefined);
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

describe("occupancy start rule (design section 7)", () => {
  const secret = "x".repeat(32);
  const deployment = (DEPLOY_ENV: string) => ({
    DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost", LIVEKIT_API_KEY: "example", // pragma: allowlist secret
    LIVEKIT_API_SECRET: secret, DISCOVERY_CURSOR_SECRET: secret, LIVEKIT_URL: "wss://voice.example.com", CONSENT_ERA: "1",
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
  });

  it.each(["staging", "production"])("%s: refused while unproven, required once proven", (env) => {
    const off = deployment(env);
    const on = { ...off, CALL_OCCUPANCY_ENABLED: "true" };
    expect(readConfig(off).CALL_OCCUPANCY_ENABLED).toBe(false);
    expect(() => readConfig(on)).toThrow(/call_occupancy_unproven/);
    expect(() => readConfig(off, true)).toThrow(/call_occupancy_required/);
    expect(readConfig(on, true).CALL_OCCUPANCY_ENABLED).toBe(true);
  });

  it.each(["development", "test"])("%s: off by default and free to switch on", (env) => {
    expect(readConfig({ DEPLOY_ENV: env }).CALL_OCCUPANCY_ENABLED).toBe(false);
    expect(readConfig({ DEPLOY_ENV: env, CALL_OCCUPANCY_ENABLED: "true" }, true).CALL_OCCUPANCY_ENABLED).toBe(true);
  });
});
