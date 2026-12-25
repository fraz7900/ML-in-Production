// Opus review of T-041 S6e1: what the asker sees, the write beside others, the migrations on a schema with rows.
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { migrate } from "@src/db.js";
import { Delivery } from "@src/delivery.js";
import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { DELETE_SQL } from "@src/talk/retention.js";
import { isolatedDatabase } from "@src/test-db.js";
import { bareReply } from "@src/test-talk-bare.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let scenarios = 0;
let events: Array<{ to: string; type: string; status: string }> = [];
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);

beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  // A role whose name starts with `slow` waits between its facts and its INSERT for a key that the test holds.
  await run(`CREATE FUNCTION test_park_talk() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF current_setting('application_name') LIKE 't029\\_slow%' THEN PERFORM pg_advisory_xact_lock(778899); END IF;
    RETURN NEW; END $$`);
  await run("CREATE TRIGGER test_park_talk BEFORE INSERT ON talk_requests FOR EACH ROW EXECUTE FUNCTION test_park_talk()");
});
afterAll(async () => { await suite?.close(); });
beforeEach(() => {
  s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` });
  events = [];
  const send = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    if ("request" in body && body.type.startsWith("talk.")) {
      events.push(...accounts.map((to) => ({ to, type: body.type as string, status: body.request.status as string })));
    }
    return send.call(this, accounts, body, ...rest);
  });
});
afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

async function people(count: number): Promise<User[]> {
  const made = await s.users(count);
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    made.map((user) => user.accountId));
  return made;
}
const ask = (from: User, to: User, role: Role = s.role("ask")) => s.send(role, "POST", "/v1/talk-requests", from,
  { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
const put = (who: User, requestsOn: boolean, role: Role = s.role("put")) =>
  s.send(role, "PUT", "/v1/me/practice", who, { requestsOn });
const get = (who: User, url: string) => s.send(s.role("read"), "GET", url, who);
const act = (who: User, id: string, action: string) => s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who,
  { requestId: id, action });
const told = (who: User) => events.filter((event) => event.to === who.accountId).map((event) => `${event.type}:${event.status}`);

// Everything the asker gets, with B's switch set before the ask and changed while the request waits.
async function story(friends: boolean, before: boolean, meanwhile: boolean | undefined, end: "cancel" | "expire") {
  const [a, b] = await people(2) as [User, User];
  if (friends) await s.befriend(a, b);
  if (!before) await put(b, false);
  events = [];
  const made = await ask(a, b);
  const id = TalkRequest.parse(made.json()).id;
  const reads = async () => [await get(a, `/v1/talk-requests/${id}`), await get(a, "/v1/talk-requests"),
    await get(a, "/v1/me/practice"), await get(a, `/v1/profiles/${b.accountId}`)];
  const seen = [made, ...await reads(), await ask(a, b)];
  if (meanwhile !== undefined) await put(b, meanwhile);
  seen.push(...await reads());
  if (end === "cancel") seen.push(await act(a, id, "cancel"));
  else await run("UPDATE talk_requests SET status = 'expired', closed_at = clock_timestamp() WHERE id = $1", id);
  // A second, then a third ask: the third is over the limit to one person.
  seen.push(...await reads(), await ask(a, b));
  await run("UPDATE talk_requests SET status = 'expired', closed_at = clock_timestamp() WHERE status = 'pending'");
  seen.push(await ask(a, b));
  const { rows } = await run("SELECT held FROM talk_requests WHERE requester = $1 ORDER BY created_at", a.accountId);
  // The handle is a random name of each test person.
  return { seen: seen.map((reply) => bareReply(reply).replaceAll(/(handle\\*":\\*")[A-Za-z0-9_]+/g, "$1name")), told: told(a), held: rows.map((row) => row.held as boolean),
    statuses: seen.map((reply) => reply.statusCode) };
}

it.each([[false, "cancel"], [true, "cancel"], [false, "expire"], [true, "expire"]] as const)(
  "gives the asker the same whatever B's switch is and does (friends: %s, end: %s)", async (friends, end) => {
    const plain = await story(friends, true, undefined, end);
    expect(plain.held).toEqual([false, false]);
    console.log("statuses", friends, end, plain.statuses.join(","));
    for (const [before, meanwhile, held] of [[false, undefined, [true, true]], [true, false, [false, true]],
      [false, true, [true, false]]] as const) {
      const other = await story(friends, before, meanwhile, end);
      expect(other.held).toEqual(held);
      expect(other.seen).toEqual(plain.seen);
      expect(other.told).toEqual(plain.told);
    }
  });

it("shows B nothing of a held request, also after the switch is on again", async () => {
  const [a, b] = await people(2) as [User, User];
  await put(b, false);
  const id = TalkRequest.parse((await ask(a, b)).json()).id;
  await put(b, true);
  expect((await get(b, "/v1/talk-requests")).json()).toEqual({ items: [] });
  for (const action of ["accept", "decline"]) expect((await act(b, id, action)).statusCode).toBe(404);
  expect(told(b)).toEqual([]);
});

// The one way in which the asker can tell: the person who is off asks them.
it("KNOWN (design section 3): an asker with an open request who is asked by the same person knows that it was held", async () => {
  const [a, b, c, d] = await people(4) as [User, User, User, User];
  await put(b, false);
  expect((await ask(a, b)).statusCode).toBe(201);
  expect((await ask(b, a)).statusCode).toBe(201);
  expect((await get(a, "/v1/talk-requests")).json<{ items: unknown[] }>().items).toHaveLength(2);
  // The control: with the switch on the second is refused.
  expect((await ask(c, d)).statusCode).toBe(201);
  expect((await ask(d, c)).statusCode).toBe(409);
});

it("does not wait for a create that has read its facts; that request is still shown", async () => {
  const [a, b] = await people(2) as [User, User];
  const gate = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(778899)"]);
  const slow = s.role("slow");
  const asking = await s.park(slow, () => ask(a, b, slow));
  const reply = await put(b, false);
  expect([reply.statusCode, reply.json()]).toEqual([200, { state: "ready", requestsOn: false }]);
  expect((await s.blockedBackends(slow)).length).toBe(1);
  await gate.release();
  expect((await asking.promise).statusCode).toBe(201);
  expect((await run("SELECT held FROM talk_requests WHERE requester = $1", a.accountId)).rows).toEqual([{ held: false }]);
  console.log("after the reply 'off', B is told:", told(b).join(","));
});

it("beside the real closing: 200 or 401, never 5xx, and the new account starts with on", async () => {
  const seen: Record<string, number> = {};
  for (let round = 0; round < 20; round += 1) {
    if (round % 10 === 0) { await s.finish(); s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` }); }
    const installId = randomUUID();
    const register = (handle: string) => s.send(s.role("setup"), "POST", "/v1/accounts", undefined, { installId, handle,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    const name = `pr${randomUUID().replaceAll("-", "").slice(0, 12).replaceAll(/\d/g, (digit) => "ghijklmnop"[Number(digit)]!)}`;
    const old = (await register(name)).json<User>();
    const closing = register(`${name}x`);
    await new Promise((resolve) => { setTimeout(resolve, round * 2); });
    const [closed, first, second] = await Promise.all([closing, put(old, false), put(old, false, s.role("other"))]);
    expect(closed.statusCode).toBe(201);
    for (const reply of [first, second]) expect([200, 401]).toContain(reply.statusCode);
    const word = `${first.statusCode},${second.statusCode}`;
    seen[word] = (seen[word] ?? 0) + 1;
    expect((await get(closed.json<User>(), "/v1/me/practice")).json()).toMatchObject({ requestsOn: true });
    expect((await put(old, true)).statusCode).toBe(401);
  }
  console.log("two writes beside a closing:", JSON.stringify(seen));
});

it("two devices at once: both get 200 and the state that is stored is the word of one of them", async () => {
  const [a] = await people(1) as [User];
  for (let round = 0; round < 12; round += 1) {
    const replies = await Promise.all([put(a, true), put(a, false, s.role("other"))]);
    expect(replies.map((reply) => reply.statusCode)).toEqual([200, 200]);
    const stored = (await run("SELECT practice_requests AS on FROM accounts WHERE id = $1", a.accountId)).rows[0]!.on as boolean;
    expect(replies.map((reply) => reply.json<{ requestsOn: boolean }>().requestsOn)).toContain(stored);
  }
});

it("032 and 033 on a schema with rows: no rewrite, everybody on, two servers at once, a second run changes nothing", async () => {
  const [a, b] = await people(2) as [User, User];
  await run("DROP INDEX ended_talk_requests");
  await run("ALTER TABLE accounts DROP COLUMN practice_requests");
  await run("DELETE FROM schema_migrations WHERE filename >= '032'");
  const node = async () => (await run("SELECT pg_relation_filenode('accounts') AS node")).rows[0]!.node as number;
  const before = await node();
  await Promise.all([migrate(suite.pool), migrate(suite.pool)]);
  expect(await node()).toBe(before);
  const rows = async () => (await run("SELECT count(*)::int AS all, count(*) FILTER (WHERE practice_requests)::int AS on FROM accounts")).rows[0]!;
  const { all, on } = await rows() as { all: number; on: number };
  expect(on).toBe(all);
  await put(b, false);
  await migrate(suite.pool);
  expect(await rows()).toEqual({ all, on: all - 1 });
  expect((await run("SELECT count(*)::int AS n FROM schema_migrations WHERE filename >= '032'")).rows).toEqual([{ n: 2 }]);
  expect((await ask(a, b)).statusCode).toBe(201);
});

it("the planner takes the new index by itself once there are many kept requests (F-T-041-2128)", async () => {
  const [a, b] = await people(2) as [User, User];
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at,
      expires_at, closed_at) SELECT 'treq_plan' || lpad(n::text, 18, '0'), 'practice', $1, $2, 'en', 'practice_short', 'cancelled',
      gen_random_uuid()::text, now() - interval '1 hour', now() - interval '59 minutes', now() - interval '1 hour'
    FROM generate_series(1, 20000) n`, a.accountId, b.accountId);
  await run("ANALYZE talk_requests");
  const plan = await run(`EXPLAIN (ANALYZE, COSTS OFF) ${DELETE_SQL}`.replace("$1", "24").replace("$2", "100"));
  const text = plan.rows.map((row) => Object.values(row)[0] as string).join("\n");
  console.log(text);
  expect(text).toContain("ended_talk_requests");
  expect(newOpaqueId("treq")).toMatch(/^treq_/);
});
