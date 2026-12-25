import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { readConfig } from "./config.js";
import { createWorld } from "./join-fixtures.js";
import { idleMedia } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-041 S4d (t041-s4-rooms.md section 7): the flag of the abandoned-call loop, its start rule, and the app wiring.

describe("occupancy start rule", () => {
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

describe.skipIf(skipDbTests)("occupancy wiring (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  // A promise and the function that keeps it.
  const gate = () => {
    let open = () => {};
    const passed = new Promise<void>((resolve) => { open = resolve; });
    return { open: () => open(), passed };
  };
  // An app over an accepted call, its timers in the test's hand. `sweeps` is what the orphan sweep's room list waits for;
  // `ready: false` leaves the start to the test.
  // `answers` is what the loop's question about a room's participants waits for.
  interface Start { sweeps?: Promise<void>; answers?: Promise<void>; ready?: boolean }
  const started = async (flags: { CALL_OCCUPANCY_ENABLED: boolean; LIVEKIT_SWEEP_ENABLED?: boolean },
    { sweeps, answers, ready = true }: Start = {}) => {
    const w = await createWorld(db.pool);
    const asked: string[] = [];
    const media = { ...idleMedia,
      rooms: async (names: string[]) => { if (names.length === 0) await sweeps; else asked.push("rooms"); return []; },
      participants: async (id: string) => { asked.push(id); await answers; return []; } };
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = buildApp({ config: { ...db.config, ...flags }, pool: db.pool, redisPrefix: db.redisPrefix, media,
      maintenance: true });
    if (ready) await app.ready();
    return { w, asked, app };
  };
  // Three of the loop's intervals, each with real time for a pass to reach LiveKit.
  const threeIntervals = async () => {
    for (let tick = 0; tick < 3; tick += 1) {
      vi.advanceTimersByTime(3_000);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  // The loop's own read of the calls, counted; the rest of the app uses the same pool.
  const loopReads = () => {
    const spy = vi.spyOn(db.pool, "query");
    return () => spy.mock.calls.filter(([sql]) => String(sql) === "SELECT id, room_sid FROM calls WHERE state = 'accepted'").length;
  };

  it("an ordinary start: the first look comes 3 s after it, not at it", async () => {
    const reads = loopReads();
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true });
    try {
      vi.advanceTimersByTime(2_999);
      expect({ reads: reads(), asked }).toEqual({ reads: 0, asked: [] });
      vi.advanceTimersByTime(1);
      expect(reads()).toBe(1);
      await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    } finally {
      await app.close();
    }
  }, 15_000);

  it("the app asks LiveKit about accepted calls when the flag is on, and nothing once it is closed", async () => {
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true });
    try {
      vi.advanceTimersByTime(3_000);
      await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    } finally {
      await app.close();
    }
    const before = asked.length;
    await threeIntervals();
    expect(asked).toHaveLength(before);
  }, 15_000);

  it("with the flag off LiveKit is never asked", async () => {
    const { asked, app } = await started({ CALL_OCCUPANCY_ENABLED: false });
    try {
      await threeIntervals();
      expect(asked).toEqual([]);
    } finally {
      await app.close();
    }
  }, 15_000);

  // F-T-041-1064: what a pass has under way is waited for, so nothing of the loop runs on after the close.
  it("a close waits for the pass of the loop that is under way", async () => {
    const answers = gate();
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true }, { answers: answers.passed });
    vi.advanceTimersByTime(3_000);
    await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    let closed = false;
    const closing = Promise.resolve(app.close()).then(() => { closed = true; });
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(closed).toBe(false);
    } finally {
      answers.open();
      await closing;
    }
  }, 15_000);

  it("closing stops the loop at once, not only after the sweep has finished", async () => {
    const sweeps = gate();
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true, LIVEKIT_SWEEP_ENABLED: true },
      { sweeps: sweeps.passed });
    vi.advanceTimersByTime(3_000);
    await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    const closing = app.close();
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const before = asked.length;
      await threeIntervals();
      expect(asked).toHaveLength(before);
    } finally {
      sweeps.open();
      await closing;
    }
  }, 15_000);

  // F-T-041-862: Fastify runs onClose only once the open requests are answered.
  it("closing stops the loop before the server drains its open requests", async () => {
    const [entered, answer] = [gate(), gate()];
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true }, { ready: false });
    app.get("/busy", async () => { entered.open(); await answer.passed; return { ok: true }; });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    vi.advanceTimersByTime(3_000);
    await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    const response = fetch(`${url}/busy`, { headers: { connection: "close" } });
    await entered.passed;
    const closing = app.close();
    try {
      await vi.waitFor(() => expect(app.server.listening).toBe(false));
      const before = asked.length;
      await threeIntervals();
      expect(asked).toHaveLength(before);
    } finally {
      answer.open();
      await response;
      await closing;
    }
  }, 15_000);

  // F-T-041-862: the preClose of the events waits for a database connection that is still on its way.
  it("closing stops the loop although an older preClose hook is still waiting", async () => {
    const [entered, release] = [gate(), gate()];
    const close = Revocations.prototype.close;
    vi.spyOn(Revocations.prototype, "close").mockImplementation(async function (this: Revocations) {
      entered.open();
      await release.passed;
      await close.call(this);
    });
    const reads = loopReads();
    const { w, asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true });
    vi.advanceTimersByTime(3_000);
    await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    const closing = app.close();
    try {
      await entered.passed;
      const before = reads();
      vi.advanceTimersByTime(9_000);
      expect(reads()).toBe(before);
    } finally {
      release.open();
      await closing;
    }
  }, 15_000);

  // F-T-041-1082: close() waits for a normal onReady hook, so the loop is started and preClose stops it right after.
  it.each(["while onReady waits for Redis", "before the onReady hook has run"])("a close called %s: the loop asks nothing",
    async (when) => {
      const [pinged, pong] = [gate(), gate()];
      vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => {
        pinged.open();
        await pong.passed;
        return "PONG";
      });
      const reads = loopReads();
      const { asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true }, { ready: false });
      const ready = app.ready();
      if (when === "while onReady waits for Redis") await pinged.passed;
      const closing = app.close();
      await new Promise((resolve) => setImmediate(resolve));
      pong.open();
      await ready;
      await closing;
      vi.advanceTimersByTime(9_000);
      expect({ reads: reads(), asked }).toEqual({ reads: 0, asked: [] });
    }, 15_000);

  // close() waits for the onReady hooks, except for one that Fastify gave up on: that one runs on beside the close.
  it("a loop that a late onReady hook reaches after the close does not start", async () => {
    const [pinged, pong] = [gate(), gate()];
    const ping = vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => {
      pinged.open();
      await pong.passed;
      return "PONG";
    });
    try {
      const { asked, app } = await started({ CALL_OCCUPANCY_ENABLED: true }, { ready: false });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      const ready = Promise.resolve(app.ready()).then(() => "ready", () => "given up");
      await pinged.passed; // the app's onReady hook is under way, the loop not yet started
      await vi.advanceTimersByTimeAsync(11_000);
      expect(await ready).toBe("given up");
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      await app.close();
      pong.open();
      await threeIntervals();
      expect(asked).toEqual([]);
    } finally {
      ping.mockRestore();
    }
  }, 15_000);
});
