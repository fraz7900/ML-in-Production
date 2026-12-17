import { describe, expect, it } from "vitest";

import { readConfig } from "./config.js";

describe("server configuration", () => {
  it("defaults to the compose origins and milestone policies", () => {
    const config = readConfig({});
    expect(config.LIVEKIT_URL).toBe("ws://localhost:7880");
    expect(config.CALL_RING_TIMEOUT_SECONDS).toBe(60);
    expect(config.CALL_MAX_DURATION_MINUTES).toBe(120);
    expect(config.LIVEKIT_TOKEN_TTL_SECONDS).toBe(60);
    expect(config.REPORT_RETENTION_DAYS).toBe(30);
    expect(config.warmup).toEqual({ minMessagesEach: 5, minAgeHours: 24 });
  });

  it.each(["0", "121", "1.5", "invalid"])("rejects a ring timeout of %s", (timeout) => {
    expect(() => readConfig({ CALL_RING_TIMEOUT_SECONDS: timeout })).toThrow();
  });

  it("requires production configuration and a canonical secure LiveKit origin", () => {
    const fixtureSecret = "x".repeat(32);
    const env = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://localhost/example",
      REDIS_URL: "redis://localhost",
      LIVEKIT_API_KEY: "example", // pragma: allowlist secret (synthetic test fixture)
      LIVEKIT_API_SECRET: fixtureSecret,
      DISCOVERY_CURSOR_SECRET: fixtureSecret,
      LIVEKIT_URL: "wss://voice.example.com/",
    };
    expect(readConfig(env).LIVEKIT_URL).toBe("wss://voice.example.com");
    expect(() => readConfig({ ...env, LIVEKIT_URL: "ws://localhost:7880" })).toThrow();
    expect(() => readConfig({ NODE_ENV: "production" })).toThrow();
  });
});
