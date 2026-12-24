// Many quick rounds of a right server against the new check: is a limit ever one millisecond above what is "left"?
import { afterAll, beforeAll, expect, it } from "vitest";

import { enforceEraBarrier } from "./consent/era.js";
import { recordingPool } from "./recording-pool.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);

const limitsOf = (log: string[]) => log.flatMap((sql) => /\["(\d+)ms","(\d+)ms"\]$/.exec(sql)?.[1] ?? []).map(Number);

it("a right server is never above what is left", async () => {
  const budget = 5_000;
  const margins = new Map<number, number>();
  let era = 1;
  for (let n = 0; n < 1_500; n++) {
    // Start at a random point inside a millisecond.
    const until = performance.now() + Math.random() * 1.5;
    while (performance.now() < until);
    // `passed` is taken again here, outside the helper, from the same two moments: before connect() and after it.
    const passed: number[] = [];
    let first: number | undefined;
    const outer = new Proxy(suite.pool, { get(target, property) {
      if (property === "connect") return async () => {
        const client = await target.connect();
        passed.push(Date.now() - first!);
        return client;
      };
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    } });
    const recorded = recordingPool(outer);
    const view = new Proxy(recorded.pool, { get(target, property) {
      if (property === "connect") first ??= Date.now();
      return Reflect.get(target, property) as unknown;
    } });
    const raise = n % 5 === 0;
    if (raise) era++;
    await enforceEraBarrier(view, era, { lockTimeoutMs: budget });
    recorded.checkouts.forEach((log, at) => {
      for (const limit of limitsOf(log)) {
        const margin = budget - passed[at]! - limit;
        margins.set(margin, (margins.get(margin) ?? 0) + 1);
      }
    });
  }
  const sorted = [...margins].sort(([a], [b]) => a - b);
  process.stderr.write(`NOTE margins ms:count ${sorted.slice(0, 12).map(([m, c]) => `${m}:${c}`).join(" ")} max ${sorted.at(-1)![0]}\n`);
  expect(sorted[0]![0]).toBeGreaterThanOrEqual(0);
}, 100_000);
