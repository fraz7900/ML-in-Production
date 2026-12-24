// The new comment in calls/must-end.ts: "each call left waits 2.5 s for a connection". A TCP relay goes silent after the
// first call of a page of 6; how long does each later call wait, with the pool's other connections idle?
import { connect, createServer, type Socket } from "node:net";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

declare const vi: any, it: any, expect: any;

it.each([1, 3])("a silent database in the middle of a page, %i warm connections of 3", async (warm: number) => {
  const suite: any = await isolatedDatabase();
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const people: any = callPeople(app, suite.pool);
  const url = new URL(suite.config.DATABASE_URL);
  const target = { host: url.hostname, port: Number(url.port || 5432) };
  let silent = false;
  const sockets: Socket[] = [];
  const relay = createServer((near) => {
    const far = connect(target);
    sockets.push(near, far);
    for (const socket of [near, far]) socket.on("error", () => undefined);
    near.on("data", (data) => { if (!silent) far.write(data); });
    far.on("data", (data) => { if (!silent) near.write(data); });
  });
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  url.hostname = "127.0.0.1";
  url.port = String((relay.address() as { port: number }).port);
  const pool = createAppPool(url.href, 3);
  pool.on("error", () => undefined);
  try {
    for (let i = 0; i < 6; i++) {
      const call = await people.practiceCall();
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.caller.accountId]);
    }
    const clients = await Promise.all(Array.from({ length: warm }, () => pool.connect()));
    for (const client of clients) client.release();
    const starts: number[] = [];
    const real = pool.connect.bind(pool) as any;
    (pool as any).connect = (...args: any[]) => {
      if (args.length === 0) { starts.push(performance.now()); if (starts.length === 2) silent = true; }
      return real(...args);
    };
    const services = { pool, config: suite.config, media: idleMedia, warnRoomCleanup: () => undefined,
      delivery: { event: async () => undefined, standard: () => undefined } } as any;
    await expect(mustEndPasses(services, new AbortController().signal)()).rejects.toBeDefined();
    const ended = performance.now();
    const waits = starts.map((at, i) => Math.round((starts[i + 1] ?? ended) - at));
    console.log(`warm ${warm}: ms for each call of the page`, JSON.stringify(waits));
  } finally {
    for (const socket of sockets) socket.destroy();
    relay.close();
    await Promise.race([pool.end(), new Promise((resolve) => setTimeout(resolve, 2_000))]);
    await app.close();
    await suite.close();
  }
});
