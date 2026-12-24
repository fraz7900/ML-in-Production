// A double tap: the second yes waited for the first. What does it get while the first makes the room?
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

import { act, callsOf, persons, sleep, stored, transaction, waits, type Server, type Suite } from "./kit.js";

describe("double tap", () => {
  let suite: Suite;
  let on: Server;
  let roomMs = 0;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    const pool = createAppPool(suite.config.DATABASE_URL, 10, "probe_double");
    const app = buildApp({ config: suite.config, pool, redisPrefix: `${suite.redisPrefix}double`,
      media: { ...idleMedia, open: async () => { if (roomMs) await sleep(roomMs); return "RM_test"; } },
      push: { standard: async () => undefined, voip: async () => undefined } });
    on = { name: "double", pool, app, count: { deadlocks: 0, errors: [] }, people: callPeople(app, suite.pool),
      close: async () => { await app.close(); await pool.end(); } };
  });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  it.each([[0, 60], [30, 20]])("the room takes %i ms, %i double taps", async (ms, rounds) => {
    roomMs = ms;
    const seen: Record<string, number> = {};
    for (let i = 0; i < rounds; i++) {
      const [a, b] = await persons(suite, on, 2);
      const id = await stored(suite, a!, b!);
      const hold = await transaction(suite.pool, (db) => db.query("SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [id]));
      const first = act(on, b!, id, "accept").then((r) => r);
      await waits(suite, on, 1);
      const second = act(on, b!, id, "accept").then((r) => r);
      await waits(suite, on, 2);
      await hold("ROLLBACK");
      const codes = [(await first).statusCode, (await second).statusCode].sort().join("+");
      seen[codes] = (seen[codes] ?? 0) + 1;
      expect(await callsOf(suite, id)).toHaveLength(1);
      expect((await act(on, b!, id, "accept")).statusCode).toBe(200);
    }
    console.log("DOUBLE TAP room", ms, "ms:", JSON.stringify(seen));
  });
});
