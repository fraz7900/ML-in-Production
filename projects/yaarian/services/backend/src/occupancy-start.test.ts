import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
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

  it("the app asks LiveKit about accepted calls when the flag is on", async () => {
    const w = await createWorld(db.pool);
    const asked: string[] = [];
    const media = { ...idleMedia, participants: async (id: string) => { asked.push(id); return []; } };
    const app = buildApp({ config: { ...db.config, CALL_OCCUPANCY_ENABLED: true }, pool: db.pool, redisPrefix: db.redisPrefix,
      media, maintenance: true });
    try {
      await app.ready();
      await vi.waitFor(() => expect(asked).toContain(w.id), { timeout: 2_000 });
    } finally {
      await app.close();
    }
  }, 15_000);
});
