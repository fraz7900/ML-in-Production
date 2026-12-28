// T-041 S3c (F-T-041-401, D-311): the ring sweep has its own 1 s timer, and waits neither for the maintenance pass nor for
// LiveKit. The sweep is wrapped only so that a test can hold one; without a hold it is the real one.
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool, startServer } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const sweeps = vi.hoisted(() => ({ hold: undefined as undefined | (() => Promise<void>) }));
vi.mock("./calls/routes.js", async (load) => {
  const real = await load<typeof import("./calls/routes.js")>();
  return { ...real, expireRingingCalls: async (services: Parameters<typeof real.expireRingingCalls>[0]) => {
    await sweeps.hold?.();
    return real.expireRingingCalls(services);
  } };
});

// Written once a minute at most, so that the sweep came again is seen by the ring that it ends.
const FAILED = '{"error":"ring_sweep_failed"}\n';
function latch() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  return { released, release };
}

describe.skipIf(skipDbTests)("T-041 S3c ring sweep (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let counter = 0;
  const open: Array<() => unknown> = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 20_000);
  afterEach(async () => {
    vi.useRealTimers();
    sweeps.hold = undefined;
    for (const close of open.splice(0).reverse()) await close();
    await suite.pool.query("DELETE FROM room_cleanup");
    await suite.pool.query("UPDATE calls SET state = 'expired' WHERE state IN ('ringing','accepted')");
  });
  afterAll(async () => { await suite?.close(); }, 15_000);

  // An app with maintenance on. `held` is a LiveKit that never answers a room close until it is released.
  async function start(extra: Partial<Parameters<typeof buildApp>[0]> = {}) {
    const held = latch();
    const closing: string[] = [];
    const missed: string[] = [];
    const logs: string[] = [];
    const app = buildApp({ ...suite, maintenance: true, log: (line) => logs.push(line),
      media: { ...roomStub().media, close: async (id) => { closing.push(id); await held.released; } },
      push: { standard: async (account, payload) => { if (payload.kind === "call.missed") missed.push(account); },
        voip: async () => undefined }, ...extra });
    open.push(() => { held.release(); return app.close(); });
    return { app, closing, missed, logs, release: held.release };
  }

  async function user(app: ReturnType<typeof buildApp>) {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `ring_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }

  // A friend call of two new accounts. It rings out `ringsFor` seconds from now; an accepted one is days past its deadline.
  async function call(app: ReturnType<typeof buildApp>, ringsFor = 0, state = "ringing") {
    const [caller, callee] = [await user(app), await user(app)];
    const [friendship, id] = [newOpaqueId("fshp"), newOpaqueId("call")];
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
      [friendship, ...[caller.accountId, callee.accountId].sort()]);
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1, $2, $3, $4, $5, now() - interval '3 days',
        CASE WHEN $5 = 'ringing' THEN now() + $6 * interval '1 second' ELSE now() - interval '2 days' END)`,
    [id, friendship, caller.accountId, callee.accountId, state, ringsFor]);
    return { id, caller, callee };
  }
  const state = async (id: string) => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
  const dueCleanup = (id: string) => suite.pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [id]);
  const cleanups = async (id: string) => (await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [id])).rowCount;

  async function expiredFrames(port: number, who: RegisterResponse) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who.sessionToken]);
    const ids: string[] = [];
    socket.addEventListener("message", (event) => {
      const frame = JSON.parse(String(event.data)) as { type: string; callId: string };
      if (frame.type === "call.expired") ids.push(frame.callId);
    });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    open.push(() => socket.close());
    return ids;
  }

  it("expires a ring while the room clean-up hangs, and the next one while the first ring's room is not yet closed", async () => {
    const h = await start();
    const port = await startServer(h.app, 0);
    const old = await call(h.app, 0, "ended");
    await dueCleanup(old.id);
    await expect.poll(() => h.closing, { timeout: 3_000 }).toContain(old.id);
    const first = await call(h.app, 3);
    const frames = [await expiredFrames(port, first.caller), await expiredFrames(port, first.callee)];
    await expect.poll(() => state(first.id), { timeout: 5_000 }).toBe("expired");
    for (const ids of frames) await expect.poll(() => ids).toEqual([first.id]);
    await expect.poll(() => h.missed).toEqual([first.callee.accountId]);
    const second = await call(h.app);
    await expect.poll(() => state(second.id), { timeout: 2_000 }).toBe("expired");
    await expect.poll(() => h.missed).toEqual([first.callee.accountId, second.callee.accountId]);
    // The room of each expired ring is left to the clean-up pass.
    expect([await cleanups(first.id), await cleanups(second.id), h.closing]).toEqual([1, 1, [old.id]]);
    h.release();
    await expect.poll(async () => (await cleanups(first.id))! + (await cleanups(second.id))!, { timeout: 4_000 }).toBe(0);
  });

  it("waits for no row that a clean-up holds, while a cancel waits for that row", async () => {
    const h = await start();
    await h.app.ready();
    const busy = await call(h.app, 3);
    await dueCleanup(busy.id);
    await expect.poll(() => h.closing, { timeout: 2_500 }).toContain(busy.id);
    await expect.poll(async () => (await suite.pool.query("SELECT 1 FROM calls WHERE id = $1 AND ring_expires_at <= now()",
      [busy.id])).rowCount, { timeout: 4_000 }).toBe(1);
    const cancel = Promise.resolve(h.app.inject({ method: "POST", url: `/v1/calls/${busy.id}/actions`,
      headers: { authorization: `Bearer ${busy.caller.sessionToken}` }, payload: { callId: busy.id, action: "cancel" } }));
    const other = await call(h.app);
    await expect.poll(() => state(other.id), { timeout: 2_000 }).toBe("expired");
    expect(await state(busy.id)).toBe("ringing");
    h.release();
    expect((await cancel).statusCode).toBe(409);
    await expect.poll(() => state(busy.id)).toBe("expired");
    expect(h.logs).not.toContain(FAILED);
  });

  it("runs every second and never twice at once, also when a sweep takes longer", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const held = latch();
    let started = 0;
    sweeps.hold = async () => { started += 1; await held.released; };
    const h = await start();
    await h.app.ready();
    open.push(held.release);
    await vi.advanceTimersByTimeAsync(999);
    expect(started).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(started).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(started).toBe(1);
    held.release();
    await expect.poll(async () => { await vi.advanceTimersByTimeAsync(1_000); return started; }).toBeGreaterThan(1);
  });

  it("is waited for on close, and no later sweep starts", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const held = latch();
    let started = 0;
    sweeps.hold = async () => { started += 1; await held.released; };
    const h = await start();
    await h.app.ready();
    open.push(held.release);
    await vi.advanceTimersByTimeAsync(1_000);
    let closed = false;
    const closing = h.app.close().then(() => { closed = true; });
    await expect(expect.poll(() => closed, { timeout: 500 }).toBe(true)).rejects.toThrow();
    held.release();
    await closing;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(started).toBe(1);
  });

  it("logs a failed sweep, tries again, and does not stop the maintenance pass", async () => {
    await suite.pool.query(`CREATE FUNCTION fail_expiry() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no'; END $$;
      CREATE TRIGGER fail_expiry BEFORE UPDATE ON calls FOR EACH ROW WHEN (NEW.state = 'expired') EXECUTE FUNCTION fail_expiry()`);
    const drop = () => suite.pool.query("DROP FUNCTION IF EXISTS fail_expiry() CASCADE");
    open.push(drop);
    const h = await start();
    h.release(); // LiveKit answers here: the pass must be free to move on
    await h.app.ready();
    const ring = await call(h.app);
    // The pass ends an over-age call after the place where it used to expire rings.
    const overAge = await call(h.app, 0, "accepted");
    await expect.poll(() => state(overAge.id), { timeout: 3_000 }).toBe("ended");
    await expect.poll(() => h.logs, { timeout: 4_000 }).toContain(FAILED);
    expect(await state(ring.id)).toBe("ringing");
    await drop();
    await expect.poll(() => state(ring.id), { timeout: 3_000 }).toBe("expired");
  });

  it("fails while all three maintenance connections are taken, and expires the ring once one is free", async () => {
    const maintenance = createAppPool(suite.config.DATABASE_URL, 3);
    open.push(() => maintenance.end());
    const h = await start({ pools: { foreground: suite.pool, maintenance, delivery: suite.pool, preAuth: suite.pool } });
    await h.app.ready();
    const taken = await Promise.all([maintenance.connect(), maintenance.connect(), maintenance.connect()]);
    const free = () => { for (const client of taken.splice(0)) client.release(); };
    open.push(free);
    const ring = await call(h.app);
    await expect.poll(() => h.logs, { timeout: 6_000 }).toContain(FAILED);
    expect(await state(ring.id)).toBe("ringing");
    free();
    await expect.poll(() => state(ring.id), { timeout: 4_000 }).toBe("expired");
  });
});
