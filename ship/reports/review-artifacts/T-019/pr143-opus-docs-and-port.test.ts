// PR #143 Opus round-1 probes for F-T-019-2324 (port reserved while the webhook is off; same defect as Astra's
// F-T-019-2302) and F-T-019-2323 (join-check.md section 4.5 still says the sweep is required outside dev/test).
import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { readConfig } from "../../src/config.js";

it.each(["development", "test"])("%s: PORT=3001 starts while the webhook listener is off", (DEPLOY_ENV) => {
  expect(readConfig({ DEPLOY_ENV }).LIVEKIT_WEBHOOK_ENABLED).toBe(false);
  expect(readConfig({ DEPLOY_ENV, PORT: "3001" }).PORT).toBe(3001);
});

it("join-check.md no longer calls the sweep required outside development and test (D-188 refuses it there)", () => {
  const doc = readFileSync(new URL("../../docs/join-check.md", import.meta.url), "utf8");
  expect(doc).not.toMatch(/LIVEKIT_SWEEP_ENABLED` \(required outside dev\/test/);
});
