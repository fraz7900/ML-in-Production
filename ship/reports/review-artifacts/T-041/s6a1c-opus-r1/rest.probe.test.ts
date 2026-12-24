// Review of S6a1c: the rest of the server under many waiting creates, with the server's OWN four pools (10, 3, 6, 3),
// not the one shared pool of the test harness.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { idleMedia, PairLockScenario, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let app: ReturnType<typeof buildApp>;
const say = (...parts: unknown[]) => { process.stdout.write(`PROBE ${parts.map((p) => typeof p === "string" ? p : JSON.stringify(p)).join(" ")}\n`); };
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  s = new PairLockScenario(suite);
  app = buildApp({ config: suite.config, redisPrefix: `${suite.redisPrefix}own`, media: idleMedia });
  await app.ready();
});
afterAll(async () => { await s?.finish(); await app?.close(); await suite?.close(); });

it("4. reads, a message, a block and a hang-up while 40 creates wait", async () => {
  const all: User[] = [];
  for (let i = 0; i < 5; i += 1) {
    all.push(...await new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}r${i}` }).users(10));
  }
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    all.map((user) => user.accountId));
  const [b, f1, f2, p1, p2, reader, blocker, other, own, ownPeer, ...askers] = all;
  const friendship = await s.befriend(f1!, f2!);
  const ownFriendship = await s.befriend(own!, ownPeer!);
  const call = await seedPracticeCall(suite.pool, p1!.accountId, p2!.accountId, { roomReadyAt: new Date(), roomNonce: `room_${randomUUID()}` });
  const send = (method: "GET" | "POST", url: string, user: User, payload?: object) => app.inject({ method, url,
    ...(payload ? { payload } : {}), headers: { authorization: `Bearer ${user.sessionToken}` } });
  const ask = (from: User) => send("POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: b!.accountId, idempotencyKey: randomUUID() });
  const timed = async (what: string, act: () => Promise<{ statusCode: number }>) => {
    const from = performance.now();
    const { statusCode } = await act();
    return `${what}: ${statusCode} after ${Math.round(performance.now() - from)} ms`;
  };
  const acts = (round: string) => Promise.all([
    timed("profile", () => send("GET", "/v1/me/profile", reader!)),
    timed("discovery", () => send("GET", "/v1/discovery?interests=music", reader!)),
    timed("message", () => send("POST", `/v1/friendships/${friendship}/messages`, f1!, { friendshipId: friendship, text: round })),
  ]);
  say("4 before", await acts("before"));
  const gate = await s.hold(s.role("holder"), [["SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [b!.accountId]]]);
  const asks = askers.map(ask);
  // One person with two creates under way (their two places among the REST requests), who then writes and hangs up.
  const two = [ask(own!), ask(own!)];
  await sleep(600);
  say("4 while waiting", await acts("while"), await timed("block", () => send("POST", "/v1/blocks", blocker!, { accountId: other!.accountId })),
    await timed("hang-up", () => send("POST", `/v1/calls/${call.callId}/actions`, p1!, { callId: call.callId, action: "end" })));
  say("4 the asker's own message beside two own creates", await timed("message", () => send("POST", `/v1/friendships/${ownFriendship}/messages`,
    own!, { friendshipId: ownFriendship, text: "own" })));
  await gate.release();
  const codes = (await Promise.all([...asks, ...two])).map((reply) => reply.statusCode);
  say("4 answers of the creates", codes.reduce<Record<string, number>>((sum, code) => ({ ...sum, [code]: (sum[code] ?? 0) + 1 }), {}));
  expect(codes.every((code) => [201, 409, 503].includes(code))).toBe(true);
});
