import { describe, expect, it } from "vitest";

import { readConfig } from "./config.js";

describe("server configuration", () => {
  it("defaults to the compose origins and milestone policies", () => {
    const config = readConfig({ NODE_ENV: "test" });
    expect(config.LIVEKIT_URL).toBe("ws://localhost:7880");
    expect(config.CALL_RING_TIMEOUT_SECONDS).toBe(60);
    expect(config.CALL_MAX_DURATION_MINUTES).toBe(120);
    expect(config.LIVEKIT_TOKEN_TTL_SECONDS).toBe(60);
    expect(config.REPORT_RETENTION_DAYS).toBe(30);
    expect(config.warmup).toEqual({ minMessagesEach: 5, minAgeHours: 24 });
  });

  it.each(["0", "121", "1.5", "invalid"])("rejects a ring timeout of %s", (timeout) => {
    expect(() => readConfig({ NODE_ENV: "test", CALL_RING_TIMEOUT_SECONDS: timeout })).toThrow();
  });

  it.each(["0", "61", "600"])("rejects a LiveKit token TTL of %s", (ttl) => {
    expect(() => readConfig({ NODE_ENV: "test", LIVEKIT_TOKEN_TTL_SECONDS: ttl })).toThrow();
  });

  it.each(["development", "test"])("accepts loopback LiveKit signaling in %s", (DEPLOY_ENV) => {
    expect(readConfig({ DEPLOY_ENV, LIVEKIT_URL: "ws://127.0.0.1:7880" }).LIVEKIT_URL).toBe("ws://127.0.0.1:7880");
    expect(() => readConfig({ DEPLOY_ENV, LIVEKIT_URL: "ws://voice.example.com" })).toThrow();
  });

  it("requires production configuration and a canonical secure LiveKit origin", () => {
    const fixtureSecret = "x".repeat(32);
    const env = {
      DEPLOY_ENV: "production",
      DATABASE_URL: "postgresql://localhost/example",
      REDIS_URL: "redis://localhost",
      LIVEKIT_API_KEY: "example", // pragma: allowlist secret (synthetic test fixture)
      LIVEKIT_API_SECRET: fixtureSecret,
      DISCOVERY_CURSOR_SECRET: fixtureSecret,
      LIVEKIT_WEBHOOK_ENABLED: "true",
      LIVEKIT_ROOM_SCOPE: "exclusive",
      LIVEKIT_URL: "wss://voice.example.com/",
      CONSENT_ERA: "1",
    };
    expect(readConfig(env).LIVEKIT_URL).toBe("wss://voice.example.com");
    expect(() => readConfig({ ...env, LIVEKIT_URL: "ws://localhost:7880" })).toThrow();
    expect(() => readConfig({ DEPLOY_ENV: "production" })).toThrow();
  });

  it.each(["staging", "production"])("requires secure DNS LiveKit signaling with DEPLOY_ENV=%s", (DEPLOY_ENV) => {
    const fixtureSecret = "x".repeat(32);
    const env = {
      DEPLOY_ENV,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://localhost/example",
      REDIS_URL: "redis://localhost",
      LIVEKIT_API_KEY: "example", // pragma: allowlist secret (synthetic test fixture)
      LIVEKIT_API_SECRET: fixtureSecret,
      DISCOVERY_CURSOR_SECRET: fixtureSecret,
      LIVEKIT_WEBHOOK_ENABLED: "true",
      LIVEKIT_ROOM_SCOPE: "exclusive",
      CONSENT_ERA: "1",
    };
    expect(readConfig({ ...env, LIVEKIT_URL: "wss://voice.example.com/" }).LIVEKIT_URL).toBe("wss://voice.example.com");
    expect(() => readConfig({ ...env, LIVEKIT_URL: "ws://localhost:7880" })).toThrow();
    expect(() => readConfig({ ...env, LIVEKIT_URL: "wss://127.0.0.1:7880" })).toThrow();
  });

  describe("CONSENT_ERA (T-030 slice 5b, D-180)", () => {
    const fixtureSecret = "x".repeat(32);
    const deployed = (DEPLOY_ENV: string) => ({
      DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost",
      LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: fixtureSecret, DISCOVERY_CURSOR_SECRET: fixtureSecret, // pragma: allowlist secret
      LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
    });

    it.each(["development", "test"])("defaults to era 1 in %s", (DEPLOY_ENV) => {
      expect(readConfig({ DEPLOY_ENV }).CONSENT_ERA).toBe(1);
      expect(readConfig({ DEPLOY_ENV, CONSENT_ERA: "5" }).CONSENT_ERA).toBe(5);
    });

    it.each(["staging", "production"])("is required in %s and never defaulted", (DEPLOY_ENV) => {
      expect(() => readConfig(deployed(DEPLOY_ENV))).toThrow();
      expect(readConfig({ ...deployed(DEPLOY_ENV), CONSENT_ERA: "3" }).CONSENT_ERA).toBe(3);
    });

    it.each(["0", "-1", "1.5", "abc", "", "9007199254740992"])("rejects an era of %j", (CONSENT_ERA) => {
      expect(() => readConfig({ ...deployed("production"), CONSENT_ERA })).toThrow();
      expect(() => readConfig({ DEPLOY_ENV: "development", CONSENT_ERA })).toThrow();
    });
  });

  describe("CONSENT_V3_ENABLED (T-030 slice 6, D-182)", () => {
    const fixtureSecret = "x".repeat(32);
    const deployed = (DEPLOY_ENV: string) => ({
      DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost", CONSENT_ERA: "1",
      LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: fixtureSecret, DISCOVERY_CURSOR_SECRET: fixtureSecret, // pragma: allowlist secret
      LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
    });

    it.each(["development", "test", "staging", "production"])("is off by default in %s", (DEPLOY_ENV) => {
      const env = DEPLOY_ENV === "development" || DEPLOY_ENV === "test" ? { DEPLOY_ENV } : deployed(DEPLOY_ENV);
      expect(readConfig(env).CONSENT_V3_ENABLED).toBe(false);
      expect(readConfig({ ...env, CONSENT_V3_ENABLED: "false" }).CONSENT_V3_ENABLED).toBe(false);
    });

    it.each(["development", "test"])("can be switched on in %s", (DEPLOY_ENV) => {
      expect(readConfig({ DEPLOY_ENV, CONSENT_V3_ENABLED: "true" }).CONSENT_V3_ENABLED).toBe(true);
    });

    it.each(["staging", "production"])("is refused when on in %s until the cutover (D-182)", (DEPLOY_ENV) => {
      expect(() => readConfig({ ...deployed(DEPLOY_ENV), CONSENT_V3_ENABLED: "true" })).toThrow();
    });

    it.each(["1", "yes", "TRUE", ""])("rejects the value %j", (CONSENT_V3_ENABLED) => {
      expect(() => readConfig({ DEPLOY_ENV: "development", CONSENT_V3_ENABLED })).toThrow();
    });
  });
});

describe("foreground capacity check (F-T-030-921, D-181)", () => {
  // Required: viewer slots + 1 socket-authorization slot + pre-auth pool + a margin of 2 <= foreground pool size.
  const sizes = (viewerSlots: number, preAuth: number, foreground: number) => ({
    DEPLOY_ENV: "test", DB_VIEWER_SLOTS: String(viewerSlots), DB_PRE_AUTH_POOL_SIZE: String(preAuth),
    DB_FOREGROUND_POOL_SIZE: String(foreground),
  });

  it.each([
    { viewerSlots: 2, preAuth: 3, foreground: 8 },
    { viewerSlots: 4, preAuth: 3, foreground: 10 },
    { viewerSlots: 1, preAuth: 2, foreground: 6 },
  ])("accepts the smallest foreground pool that keeps a margin of 2: %j", ({ viewerSlots, preAuth, foreground }) => {
    expect(readConfig(sizes(viewerSlots, preAuth, foreground)).DB_FOREGROUND_POOL_SIZE).toBe(foreground);
  });

  it.each([
    { viewerSlots: 2, preAuth: 3, foreground: 7 },
    { viewerSlots: 2, preAuth: 3, foreground: 6 },
    { viewerSlots: 4, preAuth: 3, foreground: 9 },
    { viewerSlots: 1, preAuth: 2, foreground: 5 },
  ])("rejects a foreground pool that is within the margin of K + 1 + pre-auth: %j", ({ viewerSlots, preAuth, foreground }) => {
    expect(() => readConfig(sizes(viewerSlots, preAuth, foreground))).toThrow(/foreground pool/);
  });

  it("keeps the defaults clearly below the foreground size", () => {
    const config = readConfig({ DEPLOY_ENV: "test" });
    expect(config.DB_VIEWER_SLOTS + 1 + config.DB_PRE_AUTH_POOL_SIZE).toBe(6);
    expect(config.DB_FOREGROUND_POOL_SIZE).toBe(10);
  });
});
