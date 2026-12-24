// Writes copies with the smallest repairs tried: fix-recording-pool.ts, fix-r3.test.ts, fix-routes.test.ts, and compare.test.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "m/services/backend/src");
const change = (from, to, pairs) => {
  let text = readFileSync(join(src, from), "utf8");
  for (const [old, next] of pairs) {
    if (text.split(old).length !== 2) throw new Error(`${from}: not exactly one match for ${old.slice(0, 70)}`);
    text = text.replace(old, () => next);
  }
  writeFileSync(join(src, to), text);
};

// The passed time is noted at every reply, not only at the checkout: each statement gets the one before it was sent.
change("recording-pool.ts", "fix-recording-pool.ts", [
  ["function record(client: PoolClient, log: string[]): PoolClient {\n", "function record(client: PoolClient, log: string[], passedMs: () => number): PoolClient {\n  const passed: number[] = [];\n  surelyPassedMs.set(log, passed);\n  let last = passedMs();\n"],
  ["          return (target.query as (...args: unknown[]) => unknown).call(target, request, values);\n",
    "          passed.push(last);\n          return (target.query as (...args: unknown[]) => Promise<unknown>).call(target, request, values)\n            .finally(() => { last = passedMs(); });\n"],
  ["const surelyPassedMs = new WeakMap<string[], number>();", "const surelyPassedMs = new WeakMap<string[], number[]>();"],
  ["          surelyPassedMs.set(log, Date.now() - askedAt);\n          return record(client, log);\n", "          return record(client, log, () => Date.now() - askedAt);\n"],
  ["checkouts.flatMap((log) => log.filter((sql) => sql.includes(\"set_config('lock_timeout'\"))\n    .map((sql) => ({ set: /\\[\"(\\d+)ms\",\"(\\d+)ms\"\\]$/.exec(sql), leftMs: budgetMs - surelyPassedMs.get(log)! })));",
    "checkouts.flatMap((log) => log.map((sql, at) => ({ sql, leftMs: budgetMs - surelyPassedMs.get(log)![at]! })))\n    .filter(({ sql }) => sql.includes(\"set_config('lock_timeout'\"))\n    .map(({ sql, leftMs }) => ({ set: /\\[\"(\\d+)ms\",\"(\\d+)ms\"\\]$/.exec(sql), leftMs }));"],
]);
change("pr139-r3-repro.test.ts", "fix-r3.test.ts", [["./recording-pool.js", "./fix-recording-pool.js"]]);
// An unseen wait is also put down to lateness when the request gave up (503) before it came to the lock.
change("consent-v3-routes.test.ts", "fix-routes.test.ts", [
  ["for the wait on the owner row` : undefined)", "for the wait on the owner row`\n              : response.statusCode === 503 ? \"the request gave up (503) before a wait on the owner row was seen\" : undefined)"],
]);

writeFileSync(join(src, "compare.test.ts"), `
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { enforceEraBarrier } from "./consent/era.js";
import * as fixed from "./fix-recording-pool.js";
import * as head from "./recording-pool.js";
import { isolatedDatabase } from "./test-db.js";
import * as zz from "./zz.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);

// Every round raises the era (two checkouts, eight limits). How often is each check red?
it("counts red rounds", async () => {
  const say = zz.note;
  const quiet = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const red = { head: 0, fixed: 0 };
  const rounds = 400;
  try {
    for (let n = 0; n < rounds; n++) {
      for (const [name, helper] of [["head", head], ["fixed", fixed]] as const) {
        const recorded = helper.recordingPool(suite.pool);
        await enforceEraBarrier(recorded.pool, 2 + 2 * n + (name === "head" ? 0 : 1), { lockTimeoutMs: 1_500 });
        try { helper.expectEraLimitsWithin(recorded.checkouts, 1_500); } catch { red[name]++; }
      }
    }
  } finally { quiet.mockRestore(); }
  say("red rounds of", rounds, JSON.stringify(red));
  expect(rounds).toBeGreaterThan(0);
}, 100_000);
`);
console.log("written");
