import type { Pool, PoolClient } from "pg";
import { expect } from "vitest";

// A test judges the LIMIT the server gives each wait, not the time that passed: a busy computer cannot widen a limit.

function record(client: PoolClient, log: string[]): PoolClient {
  return new Proxy(client, {
    get(target, property) {
      if (property === "query") {
        return (request: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
          const text = typeof request === "string" ? request : request.text;
          log.push(`${text} ${JSON.stringify(values ?? (typeof request === "string" ? [] : request.values ?? []))}`);
          return (target.query as (...args: unknown[]) => unknown).call(target, request, values);
        };
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** A view of `pool` that notes the SQL of every checkout made through `connect()`. */
export function recordingPool(pool: Pool): { pool: Pool; checkouts: string[][] } {
  const checkouts: string[][] = [];
  const view = new Proxy(pool, {
    get(target, property) {
      if (property === "connect") {
        return async () => {
          const log: string[] = [];
          checkouts.push(log);
          return record(await target.connect(), log);
        };
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { pool: view, checkouts };
}

/**
 * Every lock limit the era barrier set is at most `budgetMs`, and every statement limit at most 250 ms more. Each is
 * above 0, which Postgres reads as no limit at all.
 */
export function expectEraLimitsWithin(checkouts: string[][], budgetMs: number): void {
  const limits = checkouts.flat().filter((sql) => sql.includes("set_config('lock_timeout'"))
    .map((sql) => /\["(\d+)ms","(\d+)ms"\]$/.exec(sql));
  expect(limits.length, "no lock limit seen").toBeGreaterThan(0);
  for (const limit of limits) {
    expect(Number(limit?.[1])).toBeGreaterThan(0);
    expect(Number(limit?.[2])).toBeGreaterThan(0);
    expect(Number(limit?.[1])).toBeLessThanOrEqual(budgetMs);
    expect(Number(limit?.[2])).toBeLessThanOrEqual(budgetMs + 250);
  }
}
