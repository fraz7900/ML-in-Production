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

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });

// A healthy server, asked from another process once a second as a watcher would, while its event loop stands still.
for (const [ms, every] of [[0, 0], [900, 3_000], [1_200, 4_000], [2_000, 4_000], [3_000, 5_000]] as const) {
  it(`a healthy server with pauses of ${ms} ms`, { timeout: 100_000 }, async () => {
    const lines: string[] = [];
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, maintenance: true, log: (line) => { lines.push(line); } });
    const port = await startServer(app, 0);
    const watcher = fork(new URL("./watcher.mjs", import.meta.url).pathname, [String(port), "12000"], { execArgv: [] });
    const answers = new Promise<Array<{ at: number; status: number; took: number }>>((resolve) => watcher.once("message", (message) => resolve(message as never)));
    const until = performance.now() + 11_500;
    while (performance.now() < until) { await pause(every || 1_000); if (ms) block(ms); }
    const got = await answers;
    const bad = got.filter((one) => one.status !== 200);
    let row = 0, longest = 0;
    for (const one of got) { row = one.status === 200 ? 0 : row + 1; longest = Math.max(longest, row); }
    say(`pauses of ${ms} ms every ${every}: ${got.length} answers, ${bad.length} not ready, longest row ${longest}, slowest answer ${Math.max(...got.map((one) => one.took))} ms, log ${lines.filter((line) => /ready/.test(line)).length}`);
    await app.close();
  });
}

