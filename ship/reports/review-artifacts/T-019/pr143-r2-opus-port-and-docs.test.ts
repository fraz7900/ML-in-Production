// PR #143 round-2 Opus delta probes: the narrowed port rule (F-T-019-2324 / 2302) still refuses a conflict for the
// conflict reason wherever the webhook is enabled, and the D-188 docs (F-T-019-2322, 2323, plus 2361).
// Run from projects/yaarian/services/backend:
//   npx vitest run --root <worktree>/data/pr143-r2-opus port-and-docs-r2.test.ts
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readConfig } from "../../projects/yaarian/services/backend/src/config.js";

const secret = "x".repeat(32);
const base = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost",
  LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: secret, DISCOVERY_CURSOR_SECRET: secret, // pragma: allowlist secret
  LIVEKIT_URL: "wss://voice.example.com",
});
const good = { LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };

describe.each(["staging", "production"])("DEPLOY_ENV=%s keeps refusing a shared port for the conflict reason", (DEPLOY_ENV) => {
  it.each([
    ["API port on the default webhook port", { PORT: "3001" }],
    ["webhook port on the default API port", { LIVEKIT_WEBHOOK_PORT: "3000" }],
    ["both 4000", { PORT: "4000", LIVEKIT_WEBHOOK_PORT: "4000" }],
    ["both 4000, hex webhook spelling", { PORT: "4000", LIVEKIT_WEBHOOK_PORT: "0xfa0" }],
  ])("%s", (_name, extra) => {
    expect(() => readConfig({ ...base(DEPLOY_ENV), ...good, ...extra })).toThrow(/livekit_webhook_port_conflict/);
  });
  it("control: distinct ports start", () => {
    expect(readConfig({ ...base(DEPLOY_ENV), ...good, PORT: "3000" }).LIVEKIT_WEBHOOK_PORT).toBe(3001);
  });
});

describe.each(["development", "test"])("DEPLOY_ENV=%s", (DEPLOY_ENV) => {
  it("refuses PORT=3001 for the conflict reason once the webhook is enabled on its default port", () => {
    expect(() => readConfig({ DEPLOY_ENV, LIVEKIT_WEBHOOK_ENABLED: "true", PORT: "3001" })).toThrow(/livekit_webhook_port_conflict/);
  });
  it("accepts PORT=3001 with the webhook absent or explicitly false", () => {
    expect(readConfig({ DEPLOY_ENV, PORT: "3001" }).PORT).toBe(3001);
    expect(readConfig({ DEPLOY_ENV, PORT: "3001", LIVEKIT_WEBHOOK_ENABLED: "false" }).PORT).toBe(3001);
  });
});

const doc = readFileSync(new URL("../../projects/yaarian/services/backend/docs/join-check.md", import.meta.url), "utf8");

describe("join-check.md under D-188", () => {
  it("F-T-019-2323: section 4.5 no longer calls the sweep required outside dev/test", () => {
    expect(doc).not.toMatch(/required outside dev\/test/);
  });

  it("F-T-019-2322: the D-188 note says exclusive behaves like own_calls for M1 and orphan cleanup is post-M1", () => {
    expect(doc).toMatch(/exclusive` is a deployment assertion[^]*exactly as in `own_calls`[^]*orphan cleanup \(§4\.4\) is\s+post-M1/);
  });

  // F-T-019-2361 (MINOR, out-of-diff): sections 2 and 5 still describe exclusive-scope orphan removal with no M1 note.
  it("F-T-019-2361: section 2 step 1 does not claim exclusive mode removes the participant without an M1 qualifier", () => {
    const step1 = doc.slice(doc.indexOf("1. **Scope** (§5)"), doc.indexOf("2. **Probe before locks**"));
    expect(step1).toContain("exclusive");
    expect(step1).toMatch(/D-188|post-M1|M1/);
  });

  it("F-T-019-2361: section 5 does not say every room belongs to the backend in exclusive scope without an M1 qualifier", () => {
    const scope = doc.slice(doc.indexOf("- **Scope rule in the backend.**"), doc.indexOf("- **One LiveKit per test project.**"));
    expect(scope).toContain("every room belongs to the backend");
    expect(scope).toMatch(/D-188|post-M1|M1/);
  });
});
