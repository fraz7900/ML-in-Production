// Point 3: does the time of a block's 204 tell the blocker of a request they were never shown? Also with many old rows.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";

import { median, persons, server, stored, type Server, type Suite } from "./kit.js";

const EACH = 150;
describe("the time of a block", () => {
  let suite: Suite;
  let on: Server;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    on = server(suite, "time");
  });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  it.each([0, 30_000])("none, shown and held, beside %i old requests", async (old) => {
    const [b, x] = await persons(suite, on, 2);
    if (old) {
      await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key,
        status, created_at, expires_at, closed_at) SELECT 'treq_' || replace(gen_random_uuid()::text, '-', ''), 'practice', $1, $2, 'en',
        'practice_short', gen_random_uuid()::text, 'expired', now() - interval '2 days', now() - interval '2 days' + interval '1 minute',
        now() - interval '1 day' FROM generate_series(1, $3)`, [x!.accountId, b!.accountId, old]);
      await suite.pool.query("ANALYZE talk_requests");
    }
    const kinds = ["none", "shown", "held"] as const;
    const times: Record<string, number[]> = { none: [], shown: [], held: [] };
    const askers = await persons(suite, on, EACH * 3);
    for (let i = 0; i < askers.length; i++) {
      // Every order of the three comes equally often.
      const kind = kinds[(i + Math.floor(i / 3)) % 3]!;
      if (kind !== "none") await stored(suite, askers[i]!, b!, { held: kind === "held" });
      const started = performance.now();
      const reply = await on.people.block(b!, askers[i]!);
      times[kind]!.push(performance.now() - started);
      expect([reply.statusCode, reply.body]).toEqual([204, ""]);
    }
    const spread = (list: number[]) => { const s = [...list].sort((p, q) => p - q);
      return `median ${median(list).toFixed(2)} p25 ${s[Math.floor(s.length / 4)]!.toFixed(2)} p75 ${s[Math.floor(s.length * 3 / 4)]!.toFixed(2)}`; };
    console.log(process.env.FAULT ?? "as built", "old rows", old, kinds.map((kind) => `${kind}: ${times[kind]!.length} ${spread(times[kind]!)}`).join(" | "));
  });
});
