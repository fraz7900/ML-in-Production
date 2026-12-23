// Review of T-041 S3c, round 1 (Opus). Copy into services/backend/src of the tree under test and run it with vitest.
// The "measure" tests print numbers; the storm and the close test assert.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApp, createAppPool, startServer } from "./app.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";
import { joinChecker } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const FAILED = '{"error":"internal"}\n';
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

describe("S3c review", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const open: Array<() => unknown> = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterEach(async () => {
    for (const close of open.splice(0).reverse()) await close();
    await suite.pool.query("DELETE FROM room_cleanup");
    await suite.pool.query("DELETE FROM livekit_inbox");
    await suite.pool.query("UPDATE calls SET state = 'expired' WHERE state IN ('ringing','accepted')");
  }, 60_000);
  afterAll(async () => { await suite?.close(); }, 20_000);

  // The production pool sizes: foreground 10, maintenance 3, delivery 6, pre-auth 3.
  function start(media: Partial<ReturnType<typeof roomStub>["media"]>) {
    const stub = roomStub();
    const url = suite.config.DATABASE_URL;
    const pools = { foreground: createAppPool(url, 10), maintenance: createAppPool(url, 3), delivery: createAppPool(url, 6),
      preAuth: createAppPool(url, 3) };
    const logs: string[] = [];
    const missed: Array<{ account: string; friendship: string; at: number }> = [];
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, pools, maintenance: true, log: (line) => logs.push(line),
      media: { ...stub.media, ...media },
      push: { standard: async (account, payload) => {
        if (payload.kind === "call.missed") missed.push({ account, friendship: payload.friendshipId, at: Date.now() });
      }, voip: async () => undefined } });
    let closed = false;
    const close = async () => { if (!closed) { closed = true; await app.close(); await Promise.all(Object.values(pools).map((p) => p.end())); } };
    open.push(close);
    return { app, pools, logs, missed, close };
  }

  async function pair() {
    const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort() as [string, string];
    for (const id of [a, b]) await suite.pool.query(
      "INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)", [id, id.slice(0, 24)]);
    const friendship = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3, now() - interval '3 days')", [friendship, a, b]);
    return { friendship, a, b };
  }
  // Rings out at `due` (epoch ms). Returns the id.
  async function ring(p: { friendship: string; a: string; b: string }, due: number, state = "ringing") {
    const id = newOpaqueId("call");
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1,$2,$3,$4,$5, to_timestamp($6::float8 / 1000) - interval '1 minute', to_timestamp($6::float8 / 1000))`,
    [id, p.friendship, p.a, p.b, state, due]);
    return id;
  }

  it("storm: expired and missed exactly once, no deadlock, no failed sweep", async () => {
    const h = start({ close: async () => { await wait(Math.random() * 300); if (Math.random() < 0.25) throw new Error("livekit"); } });
    const port = await startServer(h.app, 0);
    const scenario = new PairLockScenario(suite);
    open.push(() => scenario.finish());
    const pairs: Array<{ caller: User; callee: User; friendship: string }> = [];
    for (let i = 0; i < 6; i += 1) {
      const [a, b] = await scenario.users(2);
      pairs.push({ caller: a!, callee: b!, friendship: await scenario.callEnabled(a!, b!) });
    }
    const frames = new Map<string, string[]>();
    const lost = new Set<string>(); // sockets the server closed during the storm
    for (const user of pairs.flatMap((p) => [p.caller, p.callee])) {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", user.sessionToken]);
      frames.set(user.accountId, []);
      socket.addEventListener("message", (event) => {
        const frame = JSON.parse(String(event.data)) as { type: string; callId?: string };
        if (frame.callId) frames.get(user.accountId)!.push(`${frame.type} ${frame.callId}`);
      });
      await new Promise<void>((resolve, reject) => { socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener("error", () => reject(new Error("socket")), { once: true }); });
      let finished = false;
      socket.addEventListener("close", () => { if (!finished) lost.add(user.accountId); });
      open.push(() => { finished = true; socket.close(); });
    }
    const statuses = new Map<string, number>();
    const send = async (label: string, method: "POST" | "PUT", url: string, user: User, payload?: object) => {
      const reply = await h.app.inject({ method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
      const key = `${label} ${reply.statusCode}`;
      statuses.set(key, (statuses.get(key) ?? 0) + 1);
      return reply.statusCode;
    };
    const calls: Array<{ id: string; pair: (typeof pairs)[number] }> = [];
    const rounds = 9;
    for (let round = 0; round < rounds; round += 1) {
      await Promise.all(pairs.map(async (p, index) => {
        const due = Date.now() + 300 + Math.random() * 900;
        const id = await ring({ friendship: p.friendship, a: p.caller.accountId, b: p.callee.accountId }, due);
        calls.push({ id, pair: p });
        const act = (action: string, user: User) => send(action, "POST", `/v1/calls/${id}/actions`, user, { callId: id, action });
        const consent = (enabled: boolean) => send("consent", "PUT", `/v1/friendships/${p.friendship}/call-consent`, p.callee,
          { friendshipId: p.friendship, enabled });
        // Around the end of the ring, and around the sweep that follows it (up to a second later).
        await wait(due - Date.now() - 120 + Math.random() * (index % 3 ? 160 : 1_100));
        const block = () => send("block", "POST", "/v1/blocks", p.caller, { accountId: p.callee.accountId });
        const work = round === rounds - 1 ? [block(), act("cancel", p.caller)]
          : [[act("accept", p.callee), act("cancel", p.caller)], [act("decline", p.callee), act("cancel", p.caller)],
            [consent(false), act("accept", p.callee)], [act("accept", p.callee), send("token", "POST", `/v1/calls/${id}/token`, p.caller)],
            [act("cancel", p.caller)], []][(round + index) % 6]!;
        await Promise.all(work);
        if ((round + index) % 6 === 2 && round < rounds - 1) await consent(true);
        for (let i = 0; i < 100; i += 1) {
          const state = (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
          if (state === "accepted") await act("end", p.caller);
          else if (state !== "ringing") break;
          await wait(100);
        }
      }));
    }
    await wait(1_500);
    const final = new Map((await suite.pool.query<{ id: string; state: string }>("SELECT id, state FROM calls WHERE id = ANY($1)", [calls.map((c) => c.id)]))
      .rows.map((row) => [row.id, row.state]));
    const tally: Record<string, number> = {};
    for (const { id } of calls) tally[final.get(id)!] = (tally[final.get(id)!] ?? 0) + 1;
    const dropped = h.logs.filter((line) => line.includes("delivery_dropped")).length;
    console.log("STORM", JSON.stringify({ tally, lostSockets: lost.size, droppedWarnings: dropped, statuses: Object.fromEntries([...statuses].sort()) }));
    for (const { id, pair: p } of calls) {
      const state = final.get(id)!;
      const expected = state === "expired" ? 1 : 0;
      for (const user of [p.caller, p.callee]) {
        expect(frames.get(user.accountId)!.filter((f) => f === `call.expired ${id}`).length, `${state} ${id}`).toBe(expected);
      }
    }
    for (const p of pairs) {
      const expiredCalls = calls.filter((c) => c.pair === p && final.get(c.id) === "expired").length;
      expect(h.missed.filter((m) => m.friendship === p.friendship).map((m) => m.account)).toEqual(Array(expiredCalls).fill(p.callee.accountId));
    }
    expect([...statuses.keys()].filter((key) => key.endsWith(" 500"))).toEqual([]);
    expect(h.logs.filter((line) => line === FAILED)).toEqual([]);
    expect(Object.keys(tally)).not.toContain("ringing");
  });

  it("measure: how late a ring ends while 10 clean-ups are due and every LiveKit call fails after 2 s", async () => {
    const h = start({ close: async () => { await wait(2_000); throw new Error("timeout"); } });
    const old = await Promise.all(Array.from({ length: 10 }, async () => ring(await pair(), Date.now() - 86_400_000, "ended")));
    for (const id of old) await suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [id]);
    await h.app.ready();
    await wait(1_300);
    const begin = Date.now() + 500;
    const due = new Map<string, number>();
    for (let i = 0; i < 24; i += 1) {
      const p = await pair();
      const at = begin + i * 437;
      due.set(p.friendship, at);
      await ring(p, at);
    }
    await expect.poll(() => h.missed.length, { timeout: 60_000, interval: 50 }).toBe(24);
    const late = h.missed.map((m) => m.at - due.get(m.friendship)!).sort((x, y) => x - y);
    console.log("OUTAGE LATENESS ms", JSON.stringify({ median: late[12], max: late.at(-1), failedSweeps: h.logs.filter((l) => l === FAILED).length }));
  });

  it("measure: 60 rings end at once with a healthy LiveKit: last ring, and last clean-up row gone", async () => {
    const h = start({ close: async () => { await wait(5); } });
    await h.app.ready();
    const pairs = await Promise.all(Array.from({ length: 60 }, pair));
    const due = Date.now() + 1_500;
    for (const p of pairs) await ring(p, due);
    await expect.poll(() => h.missed.length, { timeout: 30_000, interval: 25 }).toBeGreaterThanOrEqual(59);
    const rings = Date.now() - due;
    await expect.poll(async () => (await suite.pool.query("SELECT 1 FROM room_cleanup")).rowCount, { timeout: 40_000, interval: 25 }).toBe(0);
    console.log("BURST OF 60 ms", JSON.stringify({ lastRing: rings, lastCleanup: Date.now() - due }));
  });

  // LiveKit still sends webhooks, but its room calls hang: RemoveParticipant and DeleteRoom take 2 s each (RPC_TIMEOUT_MS), then fail.
  // Both people of each ended call reconnect once, as clients do. Each denied join starts a clean-up on the maintenance pool.
  for (const ended of [1, 3, 6]) {
    it(`measure: a ring beside the rejoins of ${ended} ended call(s) while LiveKit's room calls hang`, async () => {
      const media = { close: async () => { await wait(4_000); throw new Error("timeout"); },
        rooms: async (names: string[]) => names.map((name) => ({ name, sid: `RM_${name}`, metadata: "room_x" })),
        participants: async () => [], remove: async () => undefined };
      const h = start(media);
      await h.app.ready();
      const checker = joinChecker({ pool: h.pools.maintenance, config: suite.config, media: { ...roomStub().media, ...media },
        delivery: new Delivery(undefined), warnRoomCleanup: () => undefined } as unknown as Services);
      const events: string[] = [];
      for (let i = 0; i < ended; i += 1) {
        const p = await pair();
        const id = await ring(p, Date.now() - 600_000, "ended");
        for (const account of [p.a, p.b]) {
          const identity = newOpaqueId("cp");
          await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3)", [id, account, identity]);
          const event = newOpaqueId("ev");
          events.push(event);
          await suite.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, retry_at)
            VALUES ($1,'participant_joined', 1, $2, $3, $4, $5, now() + interval '1 hour')`, [event, id, `RM_${id}`, identity, `PA_${identity}`]);
        }
      }
      const p = await pair();
      const due = Date.now() + 300;
      await ring(p, due);
      const outcomes = Promise.allSettled(events.map((event) => checker.check(event)));
      await expect.poll(() => h.missed.length, { timeout: 60_000, interval: 25 }).toBe(1);
      console.log(`REJOINS OF ${ended}: ring ended late by ms`, h.missed[0]!.at - due, "failed sweeps",
        h.logs.filter((line) => line === FAILED).length);
      await outcomes;
    });
  }

  it("close ends within the checkout limit while all maintenance connections are taken", async () => {
    const h = start({});
    await h.app.ready();
    const taken = await Promise.all([1, 2, 3].map(() => h.pools.maintenance.connect()));
    await ring(await pair(), Date.now());
    await wait(1_200);
    const begin = Date.now();
    await h.app.close();
    const took = Date.now() - begin;
    for (const client of taken) client.release();
    console.log("CLOSE ms", took);
    expect(took).toBeLessThan(6_000);
  });
});
