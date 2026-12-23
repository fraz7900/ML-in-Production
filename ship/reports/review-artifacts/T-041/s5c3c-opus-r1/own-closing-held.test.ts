// REVIEW point 4, README line 22: an account is closed while the app's own repair of a stale room holds the call row. How long
// until the call ends? The real app with its timers, a fake LiveKit; MS: the time of each answer.
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { fakeLiveKit } from "./fake.js";

const MS = Number(process.env.MS ?? 1900);
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let livekit: Awaited<ReturnType<typeof fakeLiveKit>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  suite = await isolatedDatabase();
  livekit = await fakeLiveKit();
  app = buildApp({ config: { ...suite.config, LIVEKIT_URL: livekit.url }, pool: suite.pool, redisPrefix: suite.redisPrefix, maintenance: true });
  await app.ready();
});
afterAll(async () => { livekit.slow.ms = 0; await app.close(); livekit.close(); await suite.close(); });

it("closing beside a repair", { timeout: 90_000 }, async () => {
  const people = callPeople(app, suite.pool);
  for (let round = 0; round < 3; round++) {
    livekit.slow.ms = 0;
    const call = await people.friendCall("accepted");
    const sid = (await suite.pool.query<{ room_sid: string }>("SELECT room_sid FROM calls WHERE id = $1", [call.id])).rows[0]!.room_sid;
    const close = await people.closing(call.caller);
    livekit.slow.ms = MS;
    const from = livekit.asked.length;
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, sid]);
    await expect.poll(() => livekit.asked.length, { timeout: 10_000, interval: 5 }).toBeGreaterThan(from);
    const at = performance.now();
    expect((await close()).statusCode).toBeLessThan(300);
    const closed = Math.round(performance.now() - at);
    await expect.poll(async () => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state,
      { timeout: 40_000, interval: 50 }).toBe("ended");
    process.stdout.write(`END closing ${MS} ms round ${round}: answered after ${closed} ms, call ended after ${Math.round(performance.now() - at)} ms\n`);
  }
});
