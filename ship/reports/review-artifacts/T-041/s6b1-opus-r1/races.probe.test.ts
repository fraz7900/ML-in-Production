// Reviewer's probe: actions beside a block, a sign-out through the route, and mixed rounds: one end, told once, no deadlock.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { Delivery } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type User } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-db.js";
import { sweepTalkRequests } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/talk/end.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let n = 0;
let events: Array<{ to: string; id: string; status: string }> = [];
const lines: string[] = [];
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
}, 30_000);
afterAll(async () => { await suite?.close(); }, 20_000);
beforeEach(() => {
  s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++n}` }, {}, undefined, (line) => { lines.push(line); });
  events = [];
  const send = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    if (body.type === "talk.request.updated") events.push(...accounts.map((to) => ({ to, id: body.request.id, status: body.request.status })));
    return send.call(this, accounts, body, ...rest);
  });
});
afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });
const people = async (count: number): Promise<User[]> => {
  const made = await s.users(count);
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", made.map((u) => u.accountId));
  return made;
};
async function stored(from: User, to: User, held: boolean, ageS: number) {
  const id = newOpaqueId("treq");
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, held, idempotency_key, created_at, expires_at)
    VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5, now() - $6 * interval '1 second', now() - $6 * interval '1 second' + interval '1 minute')`,
  id, from.accountId, to.accountId, held, randomUUID(), ageS);
  return id;
}
const status = async (id: string) => (await run("SELECT status FROM talk_requests WHERE id = $1", id)).rows[0].status as string;
const act = (who: User, id: string, action: string, role = s.role("act")) => s.send(role, "POST", `/v1/talk-requests/${id}/actions`, who, { requestId: id, action });

it("an action waits for a block that is under way, at its keys, and is then a conflict", async () => {
  const [a, b] = await people(2);
  const id = await stored(a!, b!, false, 1);
  // The real block stops at the table that it writes first, with the pair key in hand.
  const table = await s.hold(s.role("holder"), ["LOCK TABLE blocks IN SHARE MODE"]);
  const blocker = s.role("block");
  const blocking = await s.park(blocker, () => s.send(blocker, "POST", "/v1/blocks", b!, { accountId: a!.accountId }));
  const role = s.role("act2");
  const acting = await s.park(role, () => act(a!, id, "cancel", role), blocker);
  const locks = (await run("SELECT l.locktype FROM pg_locks l JOIN pg_stat_activity x USING (pid) WHERE NOT l.granted AND x.application_name = $1", role.appName)).rows.map((r) => r.locktype);
  await table.release();
  expect((await blocking.promise).statusCode).toBe(204);
  console.log("action beside a block: waited for", locks, "reply", (await acting.promise).statusCode, "stored", await status(id));
  expect(locks).toEqual(["advisory"]);
  expect([(await acting.promise).statusCode, await status(id)]).toEqual([409, "withdrawn_block"]);
});

it.each([0, 38])("mixed rounds from %i: decline, cancel, two sweeps, a create of the asker and one of the person asked, a sign-out or a block", async (first) => {
  const tally: Record<string, number> = {};
  const rounds = 38;
  const bad: string[] = [];
  const sweepRole = s.role("sweep");
  const sweepOnce = () => sweepTalkRequests({ pool: sweepRole.pool, delivery: new Delivery(undefined) } as never);
  const ask = (from: User, to: User) => s.send(s.role("ask"), "POST", "/v1/talk-requests", from, { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  for (let round = first; round < first + rounds; round += 1) {
    const [a, b, c] = await people(3);
    const held = round % 5 === 4;
    const over = round % 3 === 0;
    const id = await stored(a!, b!, held, over ? 120 : 1);
    const jobs: Array<Promise<{ statusCode: number } | void>> = [act(b!, id, "decline"), act(a!, id, "cancel"), act(a!, id, "cancel"), sweepOnce(), sweepOnce(), ask(a!, c!), ask(b!, a!)];
    if (round % 4 === 1) jobs.push(s.send(s.role("act"), "DELETE", "/v1/session", a!));
    if (round % 4 === 2) jobs.push(s.send(s.role("act"), "POST", "/v1/blocks", b!, { accountId: a!.accountId }));
    const replies = (await Promise.all(jobs)).map((reply) => reply?.statusCode ?? "sweep");
    if (replies.some((code) => typeof code === "number" && code >= 500)) bad.push(`round ${round}: ${replies.join(",")}`);
    const end = await status(id);
    tally[end] = (tally[end] ?? 0) + 1;
    await new Promise((done) => setTimeout(done, 30));
    const told = events.filter((e) => e.id === id);
    const want = end === "pending" || end === "withdrawn_block" ? 0 : held ? 1 : 2;
    // A block of today ends the row without an event (S6b2).
    if (told.length !== want || new Set(told.map((e) => e.to)).size !== want) bad.push(`round ${round}: ${end}, told ${told.length}, want ${want}`);
    if (held && told.some((e) => e.to === b!.accountId)) bad.push(`round ${round}: held told to the person asked`);
    if (over && end !== "expired") bad.push(`round ${round}: over but ${end}`);
  }
  console.log("mixed rounds", rounds, JSON.stringify(tally), "bad:", bad.length, "| 5xx lines:", lines.filter((l) => l.includes('"error":"internal"')).length);
  expect(bad).toEqual([]);
});
