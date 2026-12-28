import { describe, expect, it } from "vitest";

import { readConfig } from "./config.js";

// T-019.1g-i (join-check design 1 and 5, D-188): the startup rule for the LiveKit webhook, the room scope and the
// inventory sweep. Staging and production start only with the webhook on, the exclusive scope and the sweep off.

const secret = "x".repeat(32);
const deployment = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV,
  DATABASE_URL: "postgresql://localhost/example",
  REDIS_URL: "redis://localhost",
  LIVEKIT_API_KEY: "example", // pragma: allowlist secret (synthetic test fixture)
  LIVEKIT_API_SECRET: secret,
  DISCOVERY_CURSOR_SECRET: secret,
  LIVEKIT_URL: "wss://voice.example.com",
  CONSENT_ERA: "1",
});

const WEBHOOK_VALUES = [undefined, "false", "true"] as const;
const SCOPE_VALUES = [undefined, "own_calls", "exclusive"] as const;
const SWEEP_VALUES = [undefined, "false", "true"] as const;

const flags = (webhook: string | undefined, scope: string | undefined, sweep: string | undefined) => ({
  ...(webhook === undefined ? {} : { LIVEKIT_WEBHOOK_ENABLED: webhook }),
  ...(scope === undefined ? {} : { LIVEKIT_ROOM_SCOPE: scope }),
  ...(sweep === undefined ? {} : { LIVEKIT_SWEEP_ENABLED: sweep }),
});

describe("LiveKit startup rule outside development and test (D-188)", () => {
  const combinations = WEBHOOK_VALUES.flatMap((webhook) => SCOPE_VALUES.flatMap((scope) =>
    SWEEP_VALUES.map((sweep) => ({ webhook, scope, sweep }))));

  describe.each(["staging", "production"])("DEPLOY_ENV=%s", (DEPLOY_ENV) => {
    it.each(combinations)("webhook=$webhook scope=$scope sweep=$sweep", ({ webhook, scope, sweep }) => {
      const env = { ...deployment(DEPLOY_ENV), ...flags(webhook, scope, sweep) };
      const starts = webhook === "true" && scope === "exclusive" && sweep !== "true";
      if (starts) {
        const config = readConfig(env);
        expect(config.LIVEKIT_WEBHOOK_ENABLED).toBe(true);
        expect(config.LIVEKIT_ROOM_SCOPE).toBe("exclusive");
        expect(config.LIVEKIT_SWEEP_ENABLED).toBe(false);
      } else {
        expect(() => readConfig(env)).toThrow();
      }
    });

    it("fails the default configuration (no LiveKit flags at all)", () => {
      expect(() => readConfig(deployment(DEPLOY_ENV))).toThrow(/livekit_webhook_required/);
    });

    it("names the failing rule with a fixed code", () => {
      const base = deployment(DEPLOY_ENV);
      expect(() => readConfig({ ...base, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "own_calls" }))
        .toThrow(/livekit_scope_exclusive_required/);
      expect(() => readConfig({ ...base, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", LIVEKIT_SWEEP_ENABLED: "true" }))
        .toThrow(/livekit_sweep_forbidden/);
      expect(() => readConfig({ ...base, LIVEKIT_ROOM_SCOPE: "exclusive" })).toThrow(/livekit_webhook_required/);
    });

    it("refuses an unknown scope value", () => {
      expect(() => readConfig({ ...deployment(DEPLOY_ENV), LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "shared" })).toThrow();
    });
  });

  describe.each(["development", "test"])("DEPLOY_ENV=%s", (DEPLOY_ENV) => {
    it("defaults the webhook off and the scope to own_calls", () => {
      const config = readConfig({ DEPLOY_ENV });
      expect(config.LIVEKIT_WEBHOOK_ENABLED).toBe(false);
      expect(config.LIVEKIT_ROOM_SCOPE).toBe("own_calls");
      expect(config.LIVEKIT_SWEEP_ENABLED).toBe(false);
    });

    it("lets the sweep, the webhook and the exclusive scope be enabled", () => {
      const config = readConfig({ DEPLOY_ENV, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", LIVEKIT_SWEEP_ENABLED: "true" });
      expect(config).toMatchObject({ LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_ROOM_SCOPE: "exclusive", LIVEKIT_SWEEP_ENABLED: true });
    });
  });
});

describe("LiveKit webhook listener port", () => {
  it("defaults to 3001 and accepts 0 for an ephemeral port in tests", () => {
    expect(readConfig({ DEPLOY_ENV: "test" }).LIVEKIT_WEBHOOK_PORT).toBe(3001);
    expect(readConfig({ DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_PORT: "0" }).LIVEKIT_WEBHOOK_PORT).toBe(0);
  });

  it.each(["-1", "65536", "abc", "1.5"])("rejects a port of %s", (port) => {
    expect(() => readConfig({ DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_PORT: port })).toThrow();
  });

  it("refuses the webhook port and the API port being the same nonzero port while the webhook is enabled", () => {
    const enabled = { DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_ENABLED: "true" };
    expect(() => readConfig({ ...enabled, PORT: "4000", LIVEKIT_WEBHOOK_PORT: "4000" })).toThrow(/livekit_webhook_port_conflict/);
    expect(readConfig({ ...enabled, PORT: "0", LIVEKIT_WEBHOOK_PORT: "0" }).PORT).toBe(0);
  });

  // F-T-019-2302 / F-T-019-2324: the disabled webhook reserves nothing, so PORT=3001 works as it did on main.
  it.each(["development", "test"])("%s: lets the API use PORT=3001 and any shared port while the webhook is disabled", (DEPLOY_ENV) => {
    expect(readConfig({ DEPLOY_ENV }).LIVEKIT_WEBHOOK_ENABLED).toBe(false);
    expect(readConfig({ DEPLOY_ENV, PORT: "3001" }).PORT).toBe(3001);
    expect(readConfig({ DEPLOY_ENV, PORT: "4000", LIVEKIT_WEBHOOK_PORT: "4000" }).PORT).toBe(4000);
  });

  it.each(["staging", "production"])("refuses an ephemeral webhook port in %s (LiveKit needs a fixed callback URL)", (DEPLOY_ENV) => {
    const env = { ...deployment(DEPLOY_ENV), ...flags("true", "exclusive", undefined) };
    expect(readConfig({ ...env, LIVEKIT_WEBHOOK_PORT: "3001" }).LIVEKIT_WEBHOOK_PORT).toBe(3001);
    expect(() => readConfig({ ...env, LIVEKIT_WEBHOOK_PORT: "0" })).toThrow(/livekit_webhook_port_required/);
  });
});
