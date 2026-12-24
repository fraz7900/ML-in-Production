import type { Pool, PoolClient } from "pg";
import { expect } from "vitest";

// A test judges the LIMIT the server gives each wait, not the time that passed: a busy computer cannot widen a limit.

// For each logged statement: the time that had surely passed in the server's call when it was sent, up to the last reply
// before it (the checkout, then each statement's), counted from the first `connect()`. The server starts its budget
// before that and works out a limit after that reply, so this is never more than what really passed.
const surelyPassedMs = new WeakMap<string[], number[]>();

function record(client: PoolClient, log: string[], askedAt: number): PoolClient {
  const sentAfterMs: number[] = [];
  surelyPassedMs.set(log, sentAfterMs);
  let repliedAfterMs = Date.now() - askedAt;
  return new Proxy(client, {
    get(target, property) {
      if (property === "query") {
        return (request: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
          const text = typeof request === "string" ? request : request.text;
          log.push(`${text} ${JSON.stringify(values ?? (typeof request === "string" ? [] : request.values ?? []))}`);
          sentAfterMs.push(repliedAfterMs);
          const sent = (target.query as (...args: unknown[]) => Promise<unknown>).call(target, request, values);
          return sent.finally(() => { repliedAfterMs = Date.now() - askedAt; });
        };
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** A view of `pool` that notes the SQL of every checkout made through `connect()`. Use one for each server call. */
export function recordingPool(pool: Pool): { pool: Pool; checkouts: string[][] } {
  const checkouts: string[][] = [];
  let firstAskedAt: number | undefined;
  const view = new Proxy(pool, {
    get(target, property) {
      if (property === "connect") {
        return async () => {
          const log: string[] = [];
          checkouts.push(log);
          const askedAt = (firstAskedAt ??= Date.now());
          return record(await target.connect(), log, askedAt);
        };
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { pool: view, checkouts };
}

/**
 * Every lock limit the era barrier set is at most what was left of `budgetMs` (the budget less the time that had surely
 * passed by the last reply before it was set), and every statement limit at most 250 ms more. Each is above 0, which Postgres reads as no
 * limit at all.
 */
export function expectEraLimitsWithin(checkouts: string[][], budgetMs: number): void {
  const limits = checkouts.flatMap((log) => log
    .map((sql, index) => ({ sql, leftMs: budgetMs - surelyPassedMs.get(log)![index]! }))
    .filter(({ sql }) => sql.includes("set_config('lock_timeout'"))
    .map(({ sql, leftMs }) => ({ set: /\["(\d+)ms","(\d+)ms"\]$/.exec(sql), leftMs })));
  expect(limits.length, "no lock limit seen").toBeGreaterThan(0);
  for (const { set, leftMs } of limits) {
    expect(Number(set?.[1])).toBeGreaterThan(0);
    expect(Number(set?.[2])).toBeGreaterThan(0);
    expect(Number(set?.[1])).toBeLessThanOrEqual(leftMs);
    expect(Number(set?.[2])).toBeLessThanOrEqual(leftMs + 250);
  }
}
