// How long does a 503 take that comes from the wait for the shared key, and how long an ordinary closing? The helper's
// limit is 4 s. The config gives this run a key of its own, so nobody else's suite waits.
import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { againOn503, callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

declare const vi: any, it: any, expect: any, beforeAll: any, afterAll: any;
let suite: any, app: any, people: any;
beforeAll(async () => {
  suite = await isolatedDatabase();
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  people = callPeople(app, suite.pool);
}, 20_000);
afterAll(async () => { await app?.close(); await suite?.close(); });

const timed = async (ask: () => Promise<any>) => {
  const started = performance.now();
  const { statusCode } = await ask();
  return { statusCode, ms: Math.round(performance.now() - started) };
};

it("free key: an ordinary closing of a used account with a call", async () => {
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(await timed(await people.closing((await people.practiceCall()).caller)));
  console.log("free", JSON.stringify(seen));
  expect(seen.every((one) => one.statusCode === 201)).toBe(true);
});

it("held key: each 503 takes more than 4 s, also three at once behind two slots; the helper asks again and gets 201", async () => {
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await people.closing((await people.practiceCall()).caller));
  const last = await people.closing((await people.practiceCall()).caller);
  const holder = await suite.pool.connect();
  await holder.query("BEGIN");
  await holder.query("SELECT pg_advisory_xact_lock(-1581, 1581)");
  const seen = await Promise.all(runs.map(timed));
  console.log("held", JSON.stringify(seen));
  expect(seen.every((one) => one.statusCode === 503 && one.ms > 4_000)).toBe(true);
  let asked = 0;
  const reply = againOn503(() => { asked++; return last(); });
  await new Promise((resolve) => setTimeout(resolve, 6_000));
  await holder.query("COMMIT");
  holder.release();
  expect((await reply).statusCode).toBe(201);
  console.log("asked", asked);
  expect(asked).toBe(2);
});
