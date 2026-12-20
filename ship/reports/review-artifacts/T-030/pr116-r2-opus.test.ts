// Opus second reviewer, round 2 (delta 4f1699b..296b32e), PR #116 (T-030 slice 2). Reproductions and controls.
// Place in projects/yaarian/services/backend/src/auth/ and run: npx vitest run src/auth/pr116-r2-opus.test.ts
// No database needed (fake pool and client, fake timers). All times are monotonic milliseconds.
//   F-T-030-161 (FAILS at 296b32e): two auth round trips of 30 ms each with 1000 ms left give 503, not the session.
//   F-T-030-162 (FAILS at 296b32e and on main): a caller-owned SELECT has no client-side expiry.
//   Controls (PASS at 296b32e): the same 30 ms round trips with a roomy budget, no budget, and a stalled cap refresh.
import type { Pool, PoolClient } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { deadlineAfter } from "./deadline.js";
import { authenticate } from "./routes.js";

const token = "yr1_" + "a".repeat(43);
const expired = { status: 503, code: "internal" };
const sessionRow = { accountId: "acct_x", expiresAt: new Date(Date.now() + 60_000), tokenHash: "h", checkedAt: new Date() };
const stall = () => new Promise<never>(() => undefined);
const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => { setTimeout(() => resolve(value), ms); });

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
afterEach(() => { vi.useRealTimers(); });

function run(query: (sql: string) => Promise<unknown>, budget?: number) {
  const client = { query: vi.fn((sql: unknown) => query(String((sql as { text?: string }).text ?? sql))), release: vi.fn() };
  const pool = { connect: async () => client } as unknown as Pool;
  const results: unknown[] = [];
  void authenticate(pool, token, budget === undefined ? undefined : deadlineAfter(budget)).then(
    (session) => results.push(session), (error: unknown) => results.push(error),
  );
  return { client, results };
}
// Every round trip (BEGIN/SET, SET refresh, SELECT, ROLLBACK) takes `ms`; SELECT returns a valid session row.
const slowDb = (ms: number) => (sql: string) => after(ms, { rows: /FROM sessions/i.test(sql) ? [sessionRow] : [] });

// W5: "At ingress t budget 2 s including body, pool and auth ... Cap statement/lock waits at 1.5/1 s and remaining
// budget per query. Abort at zero." Ordering: 1000 ms left at connect -> BEGIN with caps 975 takes 30 ms -> 970 left,
// caps refreshed to 945 -> SET LOCAL takes 30 ms -> 940 left < 945 -> SELECT skipped -> ROLLBACK -> 503 with ~910 ms
// of budget unused. 4f1699b (single cap, no refresh) authenticates this request.
it("F-T-030-161 a valid session with 1000 ms left and 30 ms round trips authenticates instead of 503", async () => {
  const { client, results } = run(slowDb(30), 1_000);
  await vi.advanceTimersByTimeAsync(1_000);
  const sql = client.query.mock.calls.map(([text]) => String((text as { text?: string }).text ?? text));
  expect.soft(sql.some((text) => /FROM sessions/i.test(text))).toBe(true);
  expect(results[0]).toMatchObject({ accountId: "acct_x" });
});

it("control: the same 30 ms round trips authenticate when more than 1.5 s remains at connect", async () => {
  const { results } = run(slowDb(30), 2_000);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(results[0]).toMatchObject({ accountId: "acct_x" });
});

it("control: without a budget (non-consent route, D-146) every round trip is still bounded and the lookup succeeds", async () => {
  const { results } = run(slowDb(30));
  await vi.advanceTimersByTimeAsync(1_000);
  expect(results[0]).toMatchObject({ accountId: "acct_x" });
  const stuck = run((sql) => (sql.startsWith("ROLLBACK") ? stall() : slowDb(1)(sql)));
  await vi.advanceTimersByTimeAsync(1_800);
  expect(stuck.results[0]).toMatchObject(expired);
  expect(stuck.client.release).toHaveBeenCalledTimes(1);
  expect(stuck.client.release.mock.calls[0]?.[0]).toBeTruthy();
});

it("control: a stalled cap refresh is discarded once, by the deadline", async () => {
  const { client, results } = run((sql) => (sql.startsWith("BEGIN") ? after(40, { rows: [] }) : stall()), 1_000);
  await vi.advanceTimersByTimeAsync(1_001);
  expect(results[0]).toMatchObject(expired);
  expect(client.release).toHaveBeenCalledTimes(1);
  expect(client.release.mock.calls[0]?.[0]).toBeTruthy();
});

// D-146: "Every session lookup (all routes) keeps ... the client-side expiry on every round trip". Ordering: a caller
// passes its own PoolClient (delivery.ts current(client), inside transact) -> the session SELECT stalls -> nothing
// bounds it client-side; with an explicit 300 ms deadline it is still pending at 2 s. Same code path on main.
it("F-T-030-162 a caller-owned session SELECT has a client-side expiry", async () => {
  const client = { query: vi.fn(stall), release: vi.fn() } as unknown as PoolClient;
  const results: unknown[] = [];
  void authenticate(client, token, deadlineAfter(300)).then((s) => results.push(s), (e: unknown) => results.push(e));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(results[0]).toMatchObject(expired);
});
