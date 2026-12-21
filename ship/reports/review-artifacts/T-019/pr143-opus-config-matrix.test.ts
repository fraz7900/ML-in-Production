// PR #143 Opus round-1 probe: odd spellings of the D-188 startup-rule variables in staging and production.
// Every row must refuse to start unless the webhook is on, the scope is exclusive, the sweep is off and the webhook
// port is a fixed nonzero port different from the API port.
import { describe, expect, it } from "vitest";

import { readConfig } from "../../src/config.js";

const secret = "x".repeat(32);
const base = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost",
  LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: secret, DISCOVERY_CURSOR_SECRET: secret, // pragma: allowlist secret
  LIVEKIT_URL: "wss://voice.example.com",
});
const good = { LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };

const refused: Array<[string, Record<string, string>]> = [
  ["webhook TRUE", { ...good, LIVEKIT_WEBHOOK_ENABLED: "TRUE" }],
  ["webhook 1", { ...good, LIVEKIT_WEBHOOK_ENABLED: "1" }],
  ["webhook ' true'", { ...good, LIVEKIT_WEBHOOK_ENABLED: " true" }],
  ["webhook empty", { ...good, LIVEKIT_WEBHOOK_ENABLED: "" }],
  ["scope EXCLUSIVE", { ...good, LIVEKIT_ROOM_SCOPE: "EXCLUSIVE" }],
  ["scope empty", { ...good, LIVEKIT_ROOM_SCOPE: "" }],
  ["sweep TRUE", { ...good, LIVEKIT_SWEEP_ENABLED: "TRUE" }],
  ["sweep 1", { ...good, LIVEKIT_SWEEP_ENABLED: "1" }],
  ["sweep empty", { ...good, LIVEKIT_SWEEP_ENABLED: "" }],
  ["webhook port empty (coerces to 0)", { ...good, LIVEKIT_WEBHOOK_PORT: "" }],
  ["webhook port ' ' (coerces to 0)", { ...good, LIVEKIT_WEBHOOK_PORT: " " }],
  ["webhook port 0x0", { ...good, LIVEKIT_WEBHOOK_PORT: "0x0" }],
  ["webhook port equals default API port", { ...good, LIVEKIT_WEBHOOK_PORT: "3000" }],
  ["webhook port equals API port, hex spelling", { ...good, PORT: "4000", LIVEKIT_WEBHOOK_PORT: "0xfa0" }],
  ["webhook port equals API port, exponent spelling", { ...good, PORT: "4000", LIVEKIT_WEBHOOK_PORT: "4e3" }],
];

describe.each(["staging", "production"])("DEPLOY_ENV=%s", (DEPLOY_ENV) => {
  it.each(refused)("refuses %s", (_name, extra) => {
    expect(() => readConfig({ ...base(DEPLOY_ENV), ...extra })).toThrow();
  });
  it("starts with the minimal safe set", () => {
    expect(readConfig({ ...base(DEPLOY_ENV), ...good }).LIVEKIT_WEBHOOK_PORT).toBe(3001);
  });
});

// Not a D-188 requirement, recorded for the report: what an API port of 0 does in production.
it("records: production accepts PORT=0 (ephemeral API port) next to the fixed webhook port", () => {
  expect(readConfig({ ...base("production"), ...good, PORT: "0" }).PORT).toBe(0);
});
