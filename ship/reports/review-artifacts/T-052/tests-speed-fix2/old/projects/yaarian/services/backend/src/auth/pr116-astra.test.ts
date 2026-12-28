// Run in services/backend/src/auth with Vitest. All times are monotonic milliseconds.
import type { Pool, PoolClient } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { deadlineAfter } from "./deadline.js";
import { authenticate } from "./routes.js";

const token = "yr1_" + "a".repeat(43);
const expired = { status: 503, code: "internal" };
const stall = () => new Promise<never>(() => undefined);
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
afterEach(() => { vi.useRealTimers(); });

function run(query: (sql: string) => Promise<unknown>, budget = 2000) {
  const client = { query: vi.fn(query), release: vi.fn() };
  const pool = { connect: async () => client } as unknown as Pool;
  const results: unknown[] = [];
  void authenticate(pool, token, deadlineAfter(budget)).then(
    (session) => results.push(session), (error: unknown) => results.push(error),
  );
  return { client, results };
}

it.each(["BEGIN", "ROLLBACK"])("F-T-030-101 discards a client stuck in %s", async (phase) => {
  const { client, results } = run(async (sql) => sql.trimStart().startsWith(phase) ? stall() : { rows: [] });
  await vi.advanceTimersByTimeAsync(2100);
  expect.soft(results[0]).toMatchObject(expired);
  expect.soft(client.release).toHaveBeenCalledTimes(1);
  expect(client.release.mock.calls[0]?.[0]).toBeTruthy();
});

it("F-T-030-102 never starts SELECT after setup spent the remaining budget", async () => {
  const { client } = run(async (sql) => {
    if (sql.startsWith("BEGIN")) await wait(350);
    return { rows: [] };
  }, 300);
  await vi.advanceTimersByTimeAsync(400);
  expect(client.query.mock.calls.some(([sql]) => /FROM sessions/i.test(sql))).toBe(false);
});

it("F-T-030-102 bounds a stalled SELECT by the time left after setup", async () => {
  const { client, results } = run(async (sql) => {
    if (sql.startsWith("BEGIN")) await wait(900);
    if (/FROM sessions/i.test(sql)) return stall();
    return { rows: [] };
  });
  await vi.advanceTimersByTimeAsync(2010);
  expect.soft(results[0]).toMatchObject(expired);
  expect(client.release.mock.calls[0]?.[0]).toBeTruthy();
});

it("F-T-030-102 never adds the client margin to the remaining request time", async () => {
  const { results } = run(async (sql) => /FROM sessions/i.test(sql) ? stall() : { rows: [] }, 300);
  await vi.advanceTimersByTimeAsync(310);
  expect(results[0]).toMatchObject(expired);
});

it("F-T-030-103 a caller-owned lookup crossing its deadline reports expiry before interpreting a missing row", async () => {
  const client = { query: vi.fn(async () => { await wait(400); return { rows: [] }; }), release: vi.fn() };
  const result = authenticate(client as unknown as PoolClient, token, deadlineAfter(300)).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(401);
  expect(client.release).not.toHaveBeenCalled();
  expect(await result).toMatchObject(expired);
});
