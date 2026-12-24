// Quick rounds of the barrier (two checkouts, eight limits) against the helper of this head and of its parent: how often red?
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { enforceEraBarrier } from "./consent/era.js";
import * as parent from "./old-recording-pool.js";
import * as head from "./recording-pool.js";
import { isolatedDatabase } from "./test-db.js";
import * as zz from "./zz.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);

it("counts red rounds", async () => {
  const quiet = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const red = { parent: 0, head: 0 };
  const rounds = 800;
  let era = 1;
  try {
    for (let n = 0; n < rounds; n++) {
      for (const [name, helper] of [["parent", parent], ["head", head]] as const) {
        const until = performance.now() + Math.random() * 1.5;
        while (performance.now() < until);
        const recorded = helper.recordingPool(suite.pool);
        await enforceEraBarrier(recorded.pool, ++era, { lockTimeoutMs: 1_500 });
        try { helper.expectEraLimitsWithin(recorded.checkouts, 1_500); } catch { red[name]++; }
      }
    }
  } finally { quiet.mockRestore(); }
  zz.note("red rounds of", rounds, JSON.stringify(red));
  expect(rounds).toBeGreaterThan(0);
}, 150_000);
