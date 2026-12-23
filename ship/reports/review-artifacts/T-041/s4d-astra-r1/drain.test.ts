import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";
import { createWorld } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";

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

  // An app over an accepted call, its timers in the test's hand. `sweeps` is what the orphan sweep's room list waits for.
  const started = async (flags: { CALL_OCCUPANCY_ENABLED: boolean; LIVEKIT_SWEEP_ENABLED?: boolean }, sweeps?: Promise<void>) => {
    const w = await createWorld(db.pool);
    const asked: string[] = [];
    const media = { ...idleMedia,
      rooms: async (names: string[]) => { if (names.length === 0) await sweeps; else asked.push("rooms"); return []; },
      participants: async (id: string) => { asked.push(id); return []; } };
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = buildApp({ config: { ...db.config, ...flags }, pool: db.pool, redisPrefix: db.redisPrefix, media,
      maintenance: true });
    let release!:()=>void, entered!:()=>void
    const draining=new Promise<void>(resolve=>{ entered=resolve })
    const gate=new Promise<void>(resolve=>{ release=resolve })
    app.get("/busy",async()=>{entered();await gate;return {ok:true}})
    await app.ready();
    const url=await app.listen({host:'127.0.0.1',port:0})
    const response=fetch(url+'/busy',{headers:{connection:'close'}})
    await draining; console.log("request parked")
    return { w, asked, app, response,release };
  };
  // Three of the loop's intervals, each with real time for a pass to reach LiveKit.
  const threeIntervals = async () => {
    for (let tick = 0; tick < 3; tick += 1) {
      vi.advanceTimersByTime(3_000);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  afterEach(() => { vi.useRealTimers(); });


  it("starts no new polls while Fastify is draining",async()=>{
    const {w, asked, app,response,release}=await started({CALL_OCCUPANCY_ENABLED:true})
    await vi.waitFor(()=>expect(asked).toContain(w.id))
    const closing=app.close()
    await vi.waitFor(()=>expect(app.server.listening).toBe(false))
    try {
      const before=asked.length; console.log("server stopped listening",before)
      await threeIntervals()
      console.log("after three ticks",asked.length);expect(asked.length).toBe(before)
    } finally { release(); await response; console.log('request finished'); await closing }
  })
})


