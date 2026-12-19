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
      LIVEKIT_URL: "wss://voice.example.com/",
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
    };
    expect(readConfig({ ...env, LIVEKIT_URL: "wss://voice.example.com/" }).LIVEKIT_URL).toBe("wss://voice.example.com");
    expect(() => readConfig({ ...env, LIVEKIT_URL: "ws://localhost:7880" })).toThrow();
    expect(() => readConfig({ ...env, LIVEKIT_URL: "wss://127.0.0.1:7880" })).toThrow();
  });
});
