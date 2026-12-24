import { joinChecker as perWait } from './rooms/join-perwait.js';
import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { createWorld, insertJoin, joinedEvent, postSigned, waitForPausedDenial, type World } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { drainDetached, joinChecker, processInboxEvent, retryInbox, type JoinControls } from "./rooms/join-check.js";
import type { Media } from "./rooms/media.js";
import { recordingPool } from "./recording-pool.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1d-ii (design 1 fail-closed path, 4.2 removal items, 4.5 retry): a denied participant is removed with a
// procedure bound to room and participant SIDs. LiveKit is simulated; its behaviour is the real v1.14.1 contract
// (T-019.1a): an absent room lists no participants, and a RemoveParticipant reply proves nothing.

interface Member { room: string; identity: string; sid: string }

describe.skipIf(skipDbTests)("join removal (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let members: Member[];
  let roomList: Array<{ name: string; sid: string; metadata: string }>;
  let removeCalls: string[];
  let listFails: boolean;
  let roomsFailOnce: boolean;
  let removeMode: "works" | "lost_reply" | "no_effect";
  let removals: Array<{ path: string; room: string; identity: string }>;
  let warned: number;
  const dead = new Pool({ connectionString: "postgresql://nobody@127.0.0.1:1/none", connectionTimeoutMillis: 300 }); // pragma: allowlist secret
  dead.on("error", () => undefined);
  const controls: JoinControls = { onRemoval: (entry) => removals.push(entry) };
  const unused = async () => { throw new Error("unused"); };

  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await drainDetached(db); });
  afterAll(async () => { await dead.end(); await db?.close(); }, 15_000);
  beforeEach(() => {
    members = []; roomList = []; removeCalls = []; removals = []; warned = 0;
    listFails = false; roomsFailOnce = false; removeMode = "works";
  });

  const media = (): Media => ({
    probe: unused, open: unused, occupied: unused,
    rooms: async (names) => {
      if (roomsFailOnce) { roomsFailOnce = false; throw new Error("LiveKit unreachable"); }
      return roomList.filter((room) => names.includes(room.name));
    },
    participants: async (room) => {
      if (listFails) throw new Error("LiveKit unreachable");
      return members.filter((member) => member.room === room);
    },
    remove: async (room, identity) => {
      removeCalls.push(identity);
      if (removeMode !== "no_effect") members = members.filter((member) => !(member.room === room && member.identity === identity));
      if (removeMode === "lost_reply") throw new Error("reply lost");
    },
    close: async () => { throw new Error("LiveKit unreachable"); },
  });
  const services = (over: Partial<Services> = {}): Services => ({
    pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as RateLimiter, media: media(),
    warnRoomCleanup: () => { warned += 1; }, ...over,
  });
  const sql = (text: string, args: unknown[] = []) => db.pool.query(text, args);
  const row = async (id: string) => (await sql("SELECT * FROM livekit_inbox WHERE event_id = $1", [id])).rows[0];

  // A call whose callee is blocked, so the callee's join is denied, with the callee present in the room.
  async function denied() {
    const w = await createWorld(db.pool);
    await sql("INSERT INTO blocks VALUES ($1,$2)", [w.caller, w.callee]);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    const join = await insertJoin(db.pool, w);
    members = [{ room: w.id, identity: w.identity.callee, sid: join.participantSid }];
    return { w, ...join };
  }

  it("joinChecker b=700 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 700 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

  it("perWait b=700 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...perWait(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 700 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

  it("joinChecker b=860 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 860 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

  it("perWait b=860 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...perWait(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 860 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

  it("joinChecker b=1700 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...joinChecker(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 1700 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

  it("perWait b=1700 timeout with an uncertain listing retains removal work despite a late decision", async () => {
    const w = await createWorld(db.pool);
    roomList = [{ name: w.id, sid: w.sid, metadata: w.nonce }];
    listFails = true;
    const event = joinedEvent(w, "PA_late");
    const config = { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: 650 };
    const recorded = recordingPool(db.pool);
    const listener = buildWebhookApp({ pool: db.pool, config, ...perWait(services({ config, pool: recorded.pool })) });
    await listener.listen({ host: "127.0.0.1", port: 0 });
    const a = await db.pool.connect();
    const b = await db.pool.connect();
    await a.query("BEGIN");
    await b.query("BEGIN");
    await a.query("SELECT 1 FROM calls WHERE id=$1 FOR UPDATE", [w.id]);
    await b.query("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    const freed = new Set<typeof a>();
    const free = async (client: typeof a) => {
      if (freed.has(client)) return;
      freed.add(client);
      try { await client.query("ROLLBACK"); } finally { client.release(); }
    };
    let firstWaitMs: number | undefined;
    const release = async (client: typeof a, ms: number) => {
      await new Promise(resolve => setTimeout(resolve, ms));
      if (client === a) {
        firstWaitMs = (await a.query<{ ms: number }>(`SELECT (EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000)::float8
          AS ms FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`)).rows[0]?.ms;
      }
      await free(client);
    };
    let answered = false;
    const response = postSigned((listener.server.address() as AddressInfo).port, event).finally(() => { answered = true; });
    response.catch(() => undefined);
    // The schedule starts when the decision is seen waiting for `a`, so a late request cannot find both locks gone. The
    // short hold of `a` lets a look that comes late still fall inside the 650 ms budget. Both locks are always let go.
    const released = (async () => {
      const giveUp = Date.now() + 10_000;
      let seen = false;
      while (!seen && !answered && Date.now() < giveUp) {
        seen = !!(await a.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")).rowCount;
        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));
      }
      await Promise.all([release(a, seen ? 150 : 0), release(b, seen ? 1700 : 0)]);
      return seen;
    })();
    try {
      expect(await released, "no lock wait seen on the call row").toBe(true);
      const answer = await Promise.race([response, new Promise<undefined>(resolve => setTimeout(resolve, 10_000))]);
      expect(answer?.status, "no answer, or not 503").toBe(503);
      const { state, work } = await row(event.id);
      expect({ state, work }).toEqual({ state: "pending", work: "remove" });
      // The second wait may get only what the first left of the one budget. Judged on the limit the server set, so a
      // late release of `b` cannot hide a fresh budget.
      const decision = recorded.checkouts.find(log => log.some(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE"))) ?? [];
      const after = decision.slice(decision.findIndex(sql => sql.includes("FROM calls WHERE id = $1 FOR UPDATE")) + 1);
      const limits = after.flatMap(sql => /^SET LOCAL lock_timeout = (\d+)/.exec(sql)?.[1] ?? []).map(Number);
      expect(limits.length, "no lock limit set for the second wait").toBeGreaterThan(0);
      expect(Math.max(...limits)).toBeLessThanOrEqual(650 - firstWaitMs!);
    } finally {
      // Each on its own, so that a failed look or release cannot keep a lock or the listener.
      await Promise.allSettled([released]);
      await Promise.allSettled([free(a), free(b)]);
      // A request that never answers would otherwise keep `close` waiting and hide the message above.
      listener.server.closeAllConnections();
      await listener.close();
    }
  }, 20_000);

});
