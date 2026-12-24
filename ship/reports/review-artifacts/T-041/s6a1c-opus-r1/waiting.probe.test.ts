// Review of S6a1c (2b8dc956): places, the limit, the COMMIT. Real server code; orders forced with locks or by holding back
// one answer of the database driver.
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let events: Array<{ to: string; type: string; id: string; at: number }>;
let scenarios = 0;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
const say = (...parts: unknown[]) => { process.stdout.write(`PROBE ${parts.map((p) => typeof p === "string" ? p : JSON.stringify(p)).join(" ")}\n`); };

beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  // For a role `slowcommit...` the COMMIT itself waits for the key 778 (a deferred trigger).
  await run(`CREATE FUNCTION probe_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF current_setting('application_name') LIKE 't029\\_slowcommit%' THEN PERFORM pg_advisory_xact_lock(778); END IF;
    IF current_setting('application_name') LIKE 't029\\_mixed%' AND NEW.prompt_id = 'practice_beginner'
      THEN RAISE EXCEPTION 'probe'; END IF;
    RETURN NULL; END $$`);
  await run(`CREATE CONSTRAINT TRIGGER probe_commit AFTER INSERT ON talk_requests DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION probe_commit()`);
});
afterAll(async () => { await suite?.close(); });
beforeEach(() => {
  s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` });
  events = [];
  const send = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    if ("request" in body) events.push(...accounts.map((to) => ({ to, type: body.type, id: body.request.id, at: Math.round(performance.now()) })));
    return send.call(this, accounts, body, ...rest);
  });
});
afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

async function people(count: number): Promise<User[]> {
  const made: User[] = [];
  while (made.length < count) made.push(...await s.users(Math.min(10, count - made.length)));
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    made.map((user) => user.accountId));
  return made;
}
const choice = (to: User, key = randomUUID(), promptId = "practice_short") =>
  ({ kind: "practice", language: "en", promptId, to: to.accountId, idempotencyKey: key });
const ask = (role: Role, from: User, to: User, key?: string, promptId?: string) =>
  s.send(role, "POST", "/v1/talk-requests", from, choice(to, key, promptId));
const talkKey = (who: User): [string, unknown[]] =>
  ["SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [who.accountId]];
const accountKey = (who: User): [string, unknown[]] =>
  ["SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [who.accountId]];
const taken = (role: Role) => role.pool.totalCount - role.pool.idleCount;
const rowsOf = async (who: User) => (await run("SELECT status, held FROM talk_requests WHERE requester = $1", who.accountId)).rows;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Holds back what the driver answers to one statement of one role, `ms` after the database has really done it.
function lateAnswer(role: Role, statement: RegExp, ms: number, times = 1) {
  let left = times;
  const connect = role.pool.connect.bind(role.pool) as () => Promise<any>;
  (role.pool as any).connect = (callback?: unknown) => {
    if (callback) return (Object.getPrototypeOf(role.pool).connect as Function).call(role.pool, callback);
    return connect().then((client) => {
      if (client.probed) return client;
      client.probed = true;
      const query = client.query;
      client.query = function (this: unknown, ...args: any[]) {
        const answer = query.apply(client, args);
        const text = typeof args[0] === "string" ? args[0] : args[0]?.text ?? "";
        if (left > 0 && statement.test(text) && answer?.then) {
          left -= 1;
          return answer.then(async (result: unknown) => { await sleep(ms); return result; });
        }
        return answer;
      };
      return client;
    });
  };
}

it("1a. 24 people ask one person whose talk key is held: connections in use, sampled", async () => {
  const [b, ...askers] = await people(25);
  const gate = await s.hold(s.role("holder"), [talkKey(b!)]);
  const role = s.role("ask");
  const asks = askers.map((asker) => s.start(() => ask(role, asker, b!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  await sleep(400);
  const seen: number[] = [];
  for (let i = 0; i < 40; i += 1) { seen.push(taken(role)); await sleep(10); }
  say("1a connections in use while waiting", { min: Math.min(...seen), max: Math.max(...seen), inPool: role.pool.totalCount });
  expect(Math.max(...seen)).toBe(3);
  await gate.release();
  const codes = await Promise.all(asks.map(async (one) => (await one.promise).statusCode));
  say("1a answers", codes.reduce<Record<string, number>>((sum, code) => ({ ...sum, [code]: (sum[code] ?? 0) + 1 }), {}));
  expect(taken(role)).toBe(0);
});

it("1b. a place comes back after an error, a refusal inside, a repeat inside, the limit, a client that leaves", async () => {
  const [b, c, d, w1, w2, w3, w4, e1, e2, e3, r1, r2, r3] = await people(13);
  const role = s.role("mixed");
  // Errors in the COMMIT, three times.
  const failed = [await ask(role, e1!, c!, undefined, "practice_beginner"), await ask(role, e2!, c!, undefined, "practice_beginner"),
    await ask(role, e3!, c!, undefined, "practice_beginner")].map((reply) => reply.statusCode);
  // Refused inside the place, three times: the block comes while the create waits.
  let gate = await s.hold(s.role("holder"), [talkKey(d!)]);
  let asks = [r1!, r2!, r3!].map((asker) => s.start(() => ask(role, asker, d!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  for (const asker of [r1!, r2!, r3!]) await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", d!.accountId, asker.accountId);
  await gate.release();
  const refused = await Promise.all(asks.map(async (one) => (await one.promise).statusCode));
  // The limit, three times.
  gate = await s.hold(s.role("holder"), [talkKey(b!)]);
  asks = [w1!, w2!, w3!].map((asker) => s.start(() => ask(role, asker, b!)));
  const late = await Promise.all(asks.map(async (one) => (await one.promise).statusCode));
  // A client that leaves: three that hold a place, and two that wait for one.
  const url = `${await role.app.listen({ port: 0, host: "127.0.0.1" })}/v1/talk-requests`;
  const leave = (asker: User) => {
    const body = JSON.stringify(choice(b!));
    const sent = httpRequest(url, { method: "POST", agent: false, headers: { authorization: `Bearer ${asker.sessionToken}`,
      "content-type": "application/json", "content-length": Buffer.byteLength(body) } });
    sent.on("error", () => undefined).end(body);
    return () => { sent.destroy(); };
  };
  const goers = [w1!, w2!, w3!].map(leave);
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  const waiters = [e1!, e2!].map(leave);
  await sleep(200);
  for (const go of waiters) go(); // they waited for a place only: nothing of theirs may be made afterwards
  await sleep(50);
  for (const go of goers) go();
  await sleep(50);
  await gate.release();
  await sleep(300);
  const left = [await rowsOf(e1!), await rowsOf(e2!)].map((rows) => rows.length);
  const stayed = (await Promise.all([w1!, w2!, w3!].map(rowsOf))).map((rows) => rows.length);
  say("1b", { failed, refused, late, waitersThatLeft: left, holdersThatLeft: stayed, inUse: taken(role) });
  expect([failed, refused, late, left]).toEqual([[500, 500, 500], [409, 409, 409], [503, 503, 503], [0, 0]]);
  // All three places are there again.
  gate = await s.hold(s.role("holder"), [talkKey(c!)]);
  asks = [w4!, e1!, e2!].map((asker) => s.start(() => ask(role, asker, c!)));
  await s.until("three wait again", async () => (await s.blockedBackends(role)).length === 3);
  await gate.release();
  expect(await Promise.all(asks.map(async (one) => (await one.promise).statusCode))).toEqual([201, 201, 201]);
});

it("2a. the limit ends before the COMMIT is sent: nothing stored, the key is free", async () => {
  const [a, b] = await people(2);
  const role = s.role("ask");
  const key = randomUUID();
  lateAnswer(role, /INSERT INTO talk_requests/, 2_100);
  const from = performance.now();
  const reply = await ask(role, a!, b!, key);
  const took = Math.round(performance.now() - from);
  const rows = await rowsOf(a!);
  const again = await ask(role, a!, b!, key);
  say("2a", { b: b!.accountId, reply: reply.statusCode, took, rows, again: again.statusCode, events });
  expect([reply.statusCode, rows, again.statusCode]).toEqual([503, [], 201]);
});

it("2b. the COMMIT waits in the database until the limit: nothing stored, the key is free", async () => {
  const [a, b] = await people(2);
  say("2b begins", { at: Math.round(performance.now()), b: b!.accountId, already: events });
  const gate = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(778)"]);
  const role = s.role("slowcommit");
  const key = randomUUID();
  const from = performance.now();
  const reply = await ask(role, a!, b!, key);
  const took = Math.round(performance.now() - from);
  const rows = await rowsOf(a!);
  await sleep(100);
  const told = [...events];
  await gate.release();
  const again = await ask(role, a!, b!, key);
  say("2b", { b: b!.accountId, reply: reply.statusCode, took, rows, told, again: again.statusCode, inUse: taken(role) });
  expect([reply.statusCode, rows, told, again.statusCode]).toEqual([503, [], [], 201]);
});

it("2c. the COMMIT is done, its answer comes too late: stored; the same key finds it; is the other person told?", async () => {
  const [a, b] = await people(2);
  const role = s.role("ask");
  const key = randomUUID();
  lateAnswer(role, /^COMMIT$/, 3_500);
  const from = performance.now();
  const reply = await ask(role, a!, b!, key);
  const took = Math.round(performance.now() - from);
  const rows = await rowsOf(a!);
  await sleep(100);
  const toldFirst = [...events];
  const again = await ask(role, a!, b!, key);
  await sleep(100);
  say("2c", { b: b!.accountId, reply: reply.statusCode, took, rows, toldFirst, again: again.statusCode, status: again.json().status, toldAfterRepeat: events });
  expect([reply.statusCode, rows.length, again.statusCode]).toEqual([503, 1, 200]);
});

it("2d. no connection is free after the place was got: 503 within the limit, nothing stored", async () => {
  const [a, b] = await people(2);
  const role = s.role("ask");
  const key = randomUUID();
  // The first look ends with ROLLBACK; right after it the test takes all ten connections.
  const connect = role.pool.connect.bind(role.pool) as () => Promise<any>;
  let looks = 0;
  const held: any[] = [];
  (role.pool as any).connect = (callback?: unknown) => {
    if (callback) return (Object.getPrototypeOf(role.pool).connect as Function).call(role.pool, callback);
    looks += 1;
    if (looks !== 2) return connect();
    return (async () => {
      for (let i = 0; i < 10; i += 1) held.push(await connect());
      return connect();
    })();
  };
  const from = performance.now();
  const reply = await ask(role, a!, b!, key);
  const took = Math.round(performance.now() - from);
  for (const client of held) client.release();
  await sleep(100);
  const again = await ask(role, a!, b!, key);
  say("2d", { reply: reply.statusCode, body: reply.json(), took, again: again.statusCode, inUse: taken(role) });
  expect([reply.statusCode, again.statusCode, taken(role)]).toEqual([503, 201, 0]);
  expect(took).toBeLessThan(2_600);
});

it("3a. places full: a blocked, a busy and a free person; who of them gives 503?", async () => {
  const [stuck, blocker, busy, free, x1, x2, x3, q1, q2, q3] = await people(10);
  await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", blocker!.accountId, q1!.accountId);
  await run("UPDATE accounts SET receive_calls = false WHERE id = $1", busy!.accountId);
  await s.hold(s.role("holder"), [talkKey(stuck!)]);
  const role = s.role("ask");
  const full = [x1!, x2!, x3!].map((asker) => s.start(() => ask(role, asker, stuck!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  await sleep(300);
  const timed = async (asker: User, to: User) => {
    const from = performance.now();
    const reply = await ask(role, asker, to);
    return [reply.statusCode, Math.round(performance.now() - from)];
  };
  const [blocked, held, shown] = await Promise.all([timed(q1!, blocker!), timed(q2!, busy!), timed(q3!, free!)]);
  say("3a places full", { blocked, held, shown });
  await Promise.all(full.map((one) => one.promise));
});

it("3b. how long a create keeps its place, and shown against held, when nobody is in the way", async () => {
  const all = await people(62);
  const [free, busy] = [all[60]!, all[61]!];
  await run("UPDATE accounts SET receive_calls = false WHERE id = $1", busy.accountId);
  const role = s.role("ask");
  await ask(role, all[0]!, free);
  const times: Record<string, number[]> = { shown: [], held: [] };
  for (let i = 1; i < 60; i += 1) {
    const kind = i % 2 ? "shown" : "held";
    if (kind === "shown") await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now() WHERE status = 'pending'");
    const from = performance.now();
    const reply = await ask(role, all[i]!, kind === "shown" ? free : busy);
    expect(reply.statusCode).toBe(201);
    times[kind]!.push(performance.now() - from);
  }
  const middle = (list: number[]) => Math.round([...list].sort((x, y) => x - y)[Math.floor(list.length / 2)]! * 10) / 10;
  say("3b whole request, median ms", { shown: middle(times.shown!), held: middle(times.held!) });
});

it("3c. thirty accounts ask thirty other people at once and again and again: does somebody else get through?", async () => {
  const all = await people(62);
  const role = s.role("ask");
  let stop = false;
  let floods = 0;
  // A flood of creates that all pass the first look. The limit of ten a minute is left on.
  const flood = all.slice(0, 30).map(async (asker, i) => {
    for (let n = 0; n < 10 && !stop; n += 1) {
      const reply = await ask(role, asker, all[30 + i]!);
      if (reply.statusCode === 201) floods += 1;
      await run("UPDATE talk_requests SET status = 'cancelled', closed_at = now(), created_at = created_at WHERE requester = $1 AND status = 'pending'", asker.accountId);
    }
  });
  const from = performance.now();
  const reply = await ask(role, all[60]!, all[61]!);
  const took = Math.round(performance.now() - from);
  stop = true;
  await Promise.all(flood);
  say("3c during a flood", { reply: reply.statusCode, took, floods });
  expect(reply.statusCode).toBe(201);
});

it("3d. somebody closes three accounts slowly (key held): can they fill the places with them?", async () => {
  // Three accounts of the attacker whose account key is held exclusive, as by a closing that itself waits.
  const [x1, x2, x3, y, q, z] = await people(6);
  const gate = await s.hold(s.role("holder"), [accountKey(x1!), accountKey(x2!), accountKey(x3!)]);
  const role = s.role("ask");
  const full = [x1!, x2!, x3!].map((asker) => s.start(() => ask(role, asker, y!)));
  await s.until("three wait", async () => (await s.blockedBackends(role)).length === 3);
  const from = performance.now();
  const reply = await ask(role, q!, z!);
  say("3d a stranger's create meanwhile", { reply: reply.statusCode, took: Math.round(performance.now() - from) });
  await gate.release();
  await Promise.all(full.map((one) => one.promise));
});

it("0. unused id helper keeps the import honest", () => { expect(newOpaqueId("treq")).toMatch(/^treq_/); });
