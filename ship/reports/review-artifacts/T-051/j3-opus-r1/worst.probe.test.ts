// Question 2, the worst moment: the process stands still just after the question went out to the real Postgres and Redis.
import { appendFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

import { Redis } from "ioredis";
import { afterAll, beforeAll, it } from "vitest";

import { createReadiness, createReadyPool, writable } from "@src/ready.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = new URL("../logs/readiness.txt", import.meta.url).pathname;
const say = (line: string) => appendFileSync(OUT, `[${process.env.OLD || "new"}] ${line}\n`);
const block = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until) { /* busy */ } };
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });

it("a pause that begins inside a check", { timeout: 60_000 }, async () => {
  const pool = createReadyPool(suite.config.DATABASE_URL);
  const redis = new Redis(suite.config.REDIS_URL, { commandTimeout: 1_500 });
  for (const ms of [500, 950, 1_200, 3_000]) {
    const first: boolean[] = [], back: number[] = [];
    for (let round = 0; round < 4; round += 1) {
      const ready = createReadiness({ migrated: () => true, postgres: () => writable(pool), redis: () => redis.ping() }, () => undefined);
      await ready();
      await pause(1_010);
      const asked = ready();
      setImmediate(() => block(ms));
      const good = await asked;
      first.push(good);
      const from = performance.now();
      while (!await ready()) await pause(50);
      back.push(good ? 0 : Math.round(performance.now() - from));
    }
    say(`a pause of ${ms} ms inside a check: ${first.join()}; ready again after ${back.join()} ms`);
  }
  redis.disconnect();
  await pool.end();
});
