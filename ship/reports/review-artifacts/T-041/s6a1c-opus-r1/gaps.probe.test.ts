// Review of S6a1c: two checks that the suite lacks. Green on the real code; red with FAULT=places-per-asked and with
// FAULT=time-from-the-place, which both leave talk/routes.test.ts green (28 of 28).
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let scenarios = 0;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
const say = (...parts: unknown[]) => { process.stdout.write(`PROBE ${parts.map((p) => typeof p === "string" ? p : JSON.stringify(p)).join(" ")}\n`); };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
});
afterAll(async () => { await suite?.close(); });
beforeEach(() => { s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }); });
afterEach(async () => { await s.finish(); });

async function people(count: number): Promise<User[]> {
  const made: User[] = [];
  while (made.length < count) made.push(...await s.users(Math.min(10, count - made.length)));
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", made.map((u) => u.accountId));
  return made;
}
const ask = (role: Role, from: User, to: User) => s.send(role, "POST", "/v1/talk-requests", from,
  { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
const talkKey = (who: User): [string, unknown[]] =>
  ["SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [who.accountId]];

it("three places for the whole server, also when the creates go to different people", async () => {
  const all = await people(16);
  const [asked, askers] = [all.slice(0, 8), all.slice(8)];
  await s.hold(s.role("holder"), asked.map(talkKey));
  const role = s.role("ask");
  const asks = askers.map((asker, i) => s.start(() => ask(role, asker, asked[i]!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length >= 3);
  await sleep(500);
  const waiting = (await s.blockedBackends(role)).length;
  say("creates that wait on a connection, eight different people asked", { waiting });
  await Promise.all(asks.map((one) => one.promise));
  expect(waiting).toBe(3);
});

it("2 s in all also for who waits for a place first", async () => {
  const [b, c, ...askers] = await people(9);
  // Three stuck behind the first person's key for about 1.2 s; then the place goes on to creates that are stuck behind the second's.
  const first = await s.hold(s.role("holder"), [talkKey(b!)]);
  await s.hold(s.role("second"), [talkKey(c!)]);
  const role = s.role("ask");
  const front = askers.slice(0, 3).map((asker) => s.start(() => ask(role, asker, b!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  const from = performance.now();
  const behind = askers.slice(3, 6).map((asker) => s.start(async () => {
    const reply = await ask(role, asker, c!);
    return [reply.statusCode, Math.round(performance.now() - from)] as const;
  }));
  await sleep(1_200);
  await first.release();
  const codes = await Promise.all(front.map(async (one) => (await one.promise).statusCode));
  const seen = await Promise.all(behind.map((one) => one.promise));
  say("behind a place first, then behind a key", { front: codes, seen });
  expect(seen.map(([code]) => code)).toEqual([503, 503, 503]);
  expect(Math.max(...seen.map(([, took]) => took))).toBeLessThan(2_900);
});
