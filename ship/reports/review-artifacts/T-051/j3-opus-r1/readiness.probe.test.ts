// Question 2 (F-T-051-331): no old answer makes the server ready; and how often a healthy but paused server says no.
import { fork } from "node:child_process";
import { appendFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { createReadiness } from "@src/ready.js";
import { isolatedDatabase } from "@src/test-db.js";

const OUT = new URL("../logs/readiness.txt", import.meta.url).pathname;
const say = (line: string) => appendFileSync(OUT, `[${process.env.OLD || "new"}] ${line}\n`);
const block = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until) { /* busy */ } };

// Real clock, real timers, real pauses. Every yes must rest on a check that answered within a second of its start and
// that ended at most a second (the kept result) before the question.
it("a yes always rests on an answer younger than its second", { timeout: 200_000 }, async () => {
  const wrong: string[] = [];
  let yes = 0, no = 0;
  const lanes = Array.from({ length: 60 }, async (_x, lane) => {
    let random = lane * 7919 + 1;
    const next = (max: number) => { random = (random * 48271) % 2147483647; return random % max; };
    let since = 0, done: { since: number; at: number } | undefined;
    const ready = createReadiness({ migrated: () => true, redis: async () => "PONG", postgres: async () => {
      const started = since = performance.now();
      await pause([5, 5, 900, 990, 1_000, 1_010, 1_400, 2_600][next(8)]);
      done = { since: started, at: performance.now() };
    } }, () => undefined);
    const until = performance.now() + 40_000;
    while (performance.now() < until) {
      const asked = performance.now();
      const good = await ready();
      if (good) {
        yes += 1;
        // Seen from the asking: the check that ended last took under a second, by the clock at the end of its answer.
        if (!done || done.at - done.since >= 1_000 || asked - done.at > 1_005) wrong.push(`lane ${lane}: took ${done && Math.round(done.at - done.since)}, ended ${done && Math.round(asked - done.at)} ago`);
      } else no += 1;
      await pause(next(400));
    }
    void since;
  });
  const pauses = (async () => { for (let index = 0; index < 16; index += 1) { await pause(1_500); block([200, 700, 1_100, 1_500, 2_500][index % 5]!); } })();
  await Promise.all([...lanes, pauses]);
  say(`fuzz: ${yes} yes, ${no} no, wrong yes ${wrong.length} ${JSON.stringify(wrong.slice(0, 4))}`);
  if (!process.env.OLD) expect(wrong).toEqual([]);
});

