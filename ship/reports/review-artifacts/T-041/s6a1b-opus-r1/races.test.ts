// Reviewer's probe (Opus r1): the create beside the other real routes. Orders forced with locks.
import { randomUUID } from "node:crypto";
import { format } from "node:util";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { isolatedDatabase } from "../test-db.js";
import { capturedLog } from "../test-log-lines.js";

describe("create beside the other routes", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let events: Array<{ to: string; type: string; id: string; committed: boolean }>;
  let bodies: any[];
  const logged = capturedLog();
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await run(`CREATE FUNCTION park() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF current_setting('application_name') LIKE 't029\\_slow%' THEN PERFORM pg_advisory_xact_lock(778); END IF;
      RETURN NEW; END $$`);
    await run("CREATE TRIGGER park BEFORE INSERT ON talk_requests FOR EACH ROW EXECUTE FUNCTION park()");
  }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => {
    s = new PairLockScenario(suite, {}, undefined, logged.log);
    events = []; bodies = [];
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...rest) {
      if ("request" in body && body.type.startsWith("talk")) {
        bodies.push(body);
        const row = (await run("SELECT status FROM talk_requests WHERE id = $1", body.request.id)).rows[0];
        events.push(...accounts.map((to) => ({ to, type: body.type, id: body.request.id, committed: Boolean(row) })));
      }
      return send.call(this, accounts, body, ...rest);
    });
    logged.skip();
  });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  const ready = (ids: string[]) => run(
    "UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", ids);
  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await ready(made.map((user) => user.accountId));
    return made;
  }
  const choice = (to: string, key: string = randomUUID()) => ({ kind: "practice", language: "en", promptId: "practice_short", to, idempotencyKey: key });
  const ask = (from: User, to: User, role: Role = s.role("ask"), key?: string) =>
    s.send(role, "POST", "/v1/talk-requests", from, choice(to.accountId, key));
  let n = 0;
  const register = (role: Role, installId: string, close?: string) => s.send(role, "POST", "/v1/accounts", undefined,
    { installId, handle: `zz${String.fromCharCode(97 + (n++ % 26), 97 + Math.floor(n / 26))}q`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true }, close ? { "close-account": close } : {});
  async function stored(from: User, to: User, status: string, age: string, held = false) {
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now() - $7::interval, now() - $7::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, status, held, randomUUID(), age);
    return id;
  }
  const rows = async (from: User) => (await run("SELECT status, held FROM talk_requests WHERE requester = $1 ORDER BY created_at", from.accountId)).rows;

  it("block: comes second, waits, ends the request; comes first, the asker is refused", async () => {
    const [a, b, c] = await people(3);
    const gate = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(778)"]);
    const [slow, block] = [s.role("slow"), s.role("block")];
    const first = await s.park(slow, () => ask(a!, b!, slow));
    const second = await s.park(block, () => s.send(block, "POST", "/v1/blocks", b!, { accountId: a!.accountId }), slow);
    await gate.release();
    expect([(await first.promise).statusCode, (await second.promise).statusCode]).toEqual([201, 204]);
    expect(await rows(a!)).toEqual([{ status: "withdrawn_block", held: false }]);
    // First: the block holds the pair key and waits for the row of a sweep; a person of the pair asks meanwhile.
    const old = await stored(a!, c!, "pending", "2 minutes");
    const sweep = await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [old]]]);
    const blocking = await s.park(block, () => s.send(block, "POST", "/v1/blocks", c!, { accountId: a!.accountId }));
    const quick = s.role("quick");
    const asking = await s.park(quick, () => ask(a!, c!, quick), block);
    await sweep.release();
    const reply = await asking.promise;
    expect([(await blocking.promise).statusCode, reply.statusCode, reply.json()]).toEqual([204, 409, { error: "not_available" }]);
    expect(events.every((event) => event.committed)).toBe(true);
  });

  it("closing of the asker and of the person asked, in both orders, and the line's daily count", async () => {
    const [b, d] = await people(2);
    const phone = randomUUID();
    const reg = s.role("reg");
    const a = RegisterResponse.parse((await register(reg, phone)).json());
    await ready([a.accountId]);
    for (let i = 0; i < 19; i++) await stored(a, d!, "cancelled", "1 hour");
    const confirm = await register(reg, phone);
    const header = Object.entries(confirm.headers).find(([name]) => /existing/i.test(name))!;
    const { CLOSE_ACCOUNT_HEADER } = await import("@yaarian/shared");
    const close = (role: Role) => s.send(role, "POST", "/v1/accounts", undefined, { installId: phone, handle: `newone${"abcdef"[n++ % 6]}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }, { [CLOSE_ACCOUNT_HEADER]: String(header[1]) });
    const gate = await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(778)"]);
    const slow = s.role("slow");
    const first = await s.park(slow, () => ask(a, b!, slow));
    const closer = s.role("closer");
    const closing = await s.park(closer, () => close(closer), slow);
    await gate.release();
    expect((await first.promise).statusCode).toBe(201);
    const closed = await closing.promise;
    expect(closed.statusCode).toBe(201);
    const next = RegisterResponse.parse(closed.json());
    await ready([next.accountId]);
    const over = await ask(next, b!);
    expect([over.statusCode, over.json()]).toEqual([429, { error: "day_limit" }]);
    const gone = await ask(a, b!);
    expect(gone.statusCode).toBe(401);
  });

  it("closing first: the asker who waits gets 401, the one who asks the closed account 409", async () => {
    const [x, y] = await people(2);
    const phone = randomUUID();
    const reg = s.role("reg");
    const a = RegisterResponse.parse((await register(reg, phone)).json());
    // No profile, so that no question is asked before the closing.
    await run("UPDATE accounts SET languages = '{en}', email_confirmed_at = now() WHERE id = $1", a.accountId);
    const block = await s.hold(s.role("holder"), [["SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", [a.accountId]]]);
    const closer = s.role("closer");
    const closing = await s.park(closer, () => register(closer, phone));
    await run("UPDATE accounts SET profile_set = true WHERE id = ANY($1)", [x!.accountId]);
    // The early look of both must pass: a second connection shows the closing account as ready.
    const quick = s.role("quick");
    // profile_set of the closing account is false here, so asking it is refused at once and without waiting.
    const asked = await ask(x!, a as User, quick);
    expect(asked.json()).toEqual({ error: "not_available" });
    const own = await ask(a as User, y!, quick);
    expect(own.statusCode).toBe(400);
    await block.release();
    expect((await closing.promise).statusCode).toBe(201);
    expect((await ask(a as User, y!, quick)).statusCode).toBe(401);
  });

  it("closing first with a profile: both waiting creates see the closed account", async () => {
    const [x, y] = await people(2);
    const phone = randomUUID();
    const reg = s.role("reg");
    const a = RegisterResponse.parse((await register(reg, phone)).json()) as User;
    await ready([a.accountId]);
    const confirm = await register(reg, phone);
    const value = String(Object.entries(confirm.headers).find(([name]) => /existing/i.test(name))![1]);
    const { CLOSE_ACCOUNT_HEADER } = await import("@yaarian/shared");
    const share = await s.hold(s.role("holder"), [["SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", [a.accountId]]]);
    const closer = s.role("closer");
    const closing = await s.park(closer, () => register(closer, phone, undefined && value).then(async (reply) => reply.statusCode === 409
      ? s.send(closer, "POST", "/v1/accounts", undefined, { installId: phone, handle: "closerone", clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true }, { [CLOSE_ACCOUNT_HEADER]: value }) : reply));
    const [quick, ask2] = [s.role("quick"), s.role("ask2")];
    const own = await s.park(quick, () => ask(a, y!, quick), closer);
    const asked = await s.park(ask2, () => ask(x!, a, ask2), closer);
    await share.release();
    expect((await closing.promise).statusCode).toBe(201);
    const [r1, r2] = [await own.promise, await asked.promise];
    expect([r1.statusCode, r2.statusCode, r2.json()]).toEqual([401, 409, { error: "not_available" }]);
  });

  it("sign-out of the asker and the switch going off during the wait count", async () => {
    const [a, b, c, d] = await people(4);
    const old = [await stored(a!, c!, "pending", "2 minutes"), await stored(d!, c!, "pending", "2 minutes")];
    const sweep = await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = ANY($1) FOR UPDATE", [old]]]);
    const [q1, q2] = [s.role("q_one"), s.role("q_two")];
    const signedOut = await s.park(q1, () => ask(a!, b!, q1));
    const off = await s.park(q2, () => ask(d!, b!, q2));
    expect((await s.send(s.role("out"), "DELETE", "/v1/session", a!)).statusCode).toBe(204);
    await run("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
    await sweep.release();
    const replies = [await signedOut.promise, await off.promise];
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    expect(replies.map((reply) => [reply.statusCode, reply.json<{ error: string }>().error])).toEqual([[401, "unauthorized"], [409, "practice_off"]]);
    expect(await rows(d!)).toEqual([{ status: "pending", held: false }]);
  });

  it("events: serialize in every protocol; a held ask tells nobody but the asker of the old one", async () => {
    const [a, b, c, d] = await people(4);
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", d!.accountId);
    for (const [from, to] of [[a!, b!], [c!, d!]] as const) await stored(from, to, "pending", "2 minutes");
    expect([(await ask(a!, b!)).statusCode, (await ask(c!, d!)).statusCode]).toEqual([201, 201]);
    await expect.poll(() => events.length).toBe(5);
    const mine = (who: User) => events.filter((event) => event.to === who.accountId).map((event) => event.type);
    expect(mine(a!)).toEqual(mine(c!));
    expect(mine(b!)).toEqual(["talk.request.updated", "talk.request.received"]);
    expect(mine(d!)).toEqual(["talk.request.updated"]);
    vi.restoreAllMocks();
    const delivery = new Delivery(undefined);
    const frames: string[] = [];
    delivery.subscribe("x", async (serialize) => { for (const p of ["yaarian.v1", "yaarian.v2", "yaarian.v3"] as const) frames.push(serialize(p)); });
    for (const body of bodies) await delivery.event(["x"], body);
    expect(frames.length).toBe(bodies.length * 3);
  });

  it("a held request of the other does not stand in the way and is left alone", async () => {
    const [a, b] = await people(2);
    await stored(b!, a!, "pending", "1 second", true);
    const reply = await ask(a!, b!);
    expect(reply.statusCode).toBe(201);
    expect(await rows(b!)).toEqual([{ status: "pending", held: true }]);
    const late = await people(2);
    await stored(late[1]!, late[0]!, "pending", "2 minutes", true);
    expect((await ask(late[0]!, late[1]!)).statusCode).toBe(201);
    expect(await rows(late[1]!)).toEqual([{ status: "pending", held: true }]);
  });

  it("many at once: asks, blocks, rings, sweeps, sign-outs; no 5xx, no limit passed", async () => {
    await s.finish();
    s = new PairLockScenario(suite, { TALK_REQUEST_TTL_SECONDS: 1, TALK_REQUESTS_PER_DAY: 1000, TALK_REQUESTS_PER_PERSON_PER_DAY: 100, TALK_OPEN_FOR_RECIPIENT: 2 }, undefined, logged.log);
    logged.skip();
    const all = await people(10);
    const pairs: Array<[User, User, string]> = [];
    for (const [i, j] of [[0, 1], [2, 3], [4, 5]] as const) pairs.push([all[i]!, all[j]!, await s.callEnabled(all[i]!, all[j]!)]);
    await run("DELETE FROM talk_requests");
    const roles = ["w1", "w2", "w3"].map((name) => s.role(name));
    const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;
    const seen = new Map<string, number>();
    const note = (what: string, code: number) => seen.set(`${what} ${code}`, (seen.get(`${what} ${code}`) ?? 0) + 1);
    const until = Date.now() + 25_000;
    let worst = 0;
    const watch = async () => { while (Date.now() < until) {
      const { rows: bad } = await run(`SELECT recipient, count(*)::int AS c FROM talk_requests WHERE status = 'pending' AND NOT held
        AND expires_at > clock_timestamp() GROUP BY 1 ORDER BY 2 DESC LIMIT 1`);
      worst = Math.max(worst, bad[0]?.c ?? 0);
    } };
    const asker = async (role: Role) => { while (Date.now() < until) {
      const from = pick(all); const to = Math.random() < 0.5 ? all[0]! : pick(all);
      if (from === to) continue;
      note("ask", (await ask(from, to, role)).statusCode);
    } };
    const ager = async () => { while (Date.now() < until) {
      // As a cancel (row lock), and as the later sweep.
      await run("UPDATE talk_requests SET status = 'cancelled', closed_at = clock_timestamp() WHERE id IN (SELECT id FROM talk_requests WHERE status = 'pending' ORDER BY random() LIMIT 1 FOR UPDATE SKIP LOCKED)");
      if (Math.random() < 0.3) await run("UPDATE talk_requests SET status = 'expired', closed_at = clock_timestamp() WHERE id IN (SELECT id FROM talk_requests WHERE status = 'pending' AND expires_at <= clock_timestamp() ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED)");
      await new Promise((resolve) => setTimeout(resolve, 60));
      await run("DELETE FROM talk_requests WHERE status <> 'pending'");
    } };
    const ringer = async (role: Role) => { while (Date.now() < until) {
      const [x, y, id] = pick(pairs);
      const reply = await s.send(role, "POST", "/v1/calls", Math.random() < 0.5 ? x : y, { friendshipId: id });
      note("ring", reply.statusCode);
      await run("UPDATE calls SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup' WHERE state <> 'ended'");
    } };
    const blocker = async (role: Role) => { while (Date.now() < until) {
      const [x, y] = [all[8]!, pick(all.slice(0, 8))];
      note("block", (await s.send(role, "POST", "/v1/blocks", x, { accountId: y.accountId })).statusCode);
      await run("DELETE FROM blocks");
    } };
    await Promise.all([...roles, ...roles].map(asker).concat(ager(), watch(), ringer(s.role("ring")), blocker(s.role("blocker"))));
    process.stderr.write(String.raw`
`+format("STRESS", JSON.stringify([...seen]), "most open for one", worst) + "\n");
    const words = new Map<string, number>();
    for (const word of await logged.refusals(0)) words.set(String(word), (words.get(String(word)) ?? 0) + 1);
    process.stderr.write(format("WORDS", JSON.stringify([...words]), "held", (await run("SELECT count(*) FROM talk_requests WHERE held")).rows[0].count) + "\n");
    expect([...seen.keys()].filter((key) => /^ask 5|^block 5|^ring 500/.test(key))).toEqual([]);
    expect(worst).toBeLessThanOrEqual(2);
  });

  it("repeat of an accepted and of a cancelled one, and the length from the setting", async () => {
    const [a, b, c] = await people(3);
    const { seedPracticeCall } = await import("../test-practice-call.js");
    const seed = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId, { state: "ended", endedAt: new Date(), endKind: "hangup" });
    const { rows: [row] } = await run("SELECT idempotency_key AS key, prompt_id AS prompt FROM talk_requests WHERE id = $1", seed.requestId);
    const again = await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!, { ...choice(b!.accountId, row.key), promptId: row.prompt });
    expect([again.statusCode, again.json()]).toMatchObject([200, { status: "accepted", callId: seed.callId }]);
    const key = randomUUID();
    const role = s.role("ask");
    expect((await ask(c!, b!, role, key)).statusCode).toBe(201);
    await run("UPDATE talk_requests SET status = 'cancelled', closed_at = clock_timestamp() WHERE requester = $1", c!.accountId);
    expect((await ask(c!, b!, role, key)).json()).toMatchObject({ status: "cancelled" });
    // The repeat waits for nobody.
    await s.hold(s.role("holder"), [["SELECT pg_advisory_xact_lock(lock_seq, 0) FROM accounts WHERE id = $1", [c!.accountId]]]);
    expect((await ask(c!, b!, role, key)).statusCode).toBe(200);
  });

  it("time: held against shown", async () => {
    const all = await people(4);
    const [a, b, c, d] = all as [User, User, User, User];
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", d.accountId);
    const took: Record<string, number[]> = { shown: [], held: [] };
    for (let i = 0; i < 150; i++) {
      for (const [name, from, to] of [["shown", a, b], ["held", c, d]] as const) {
        const start = performance.now();
        const reply = await ask(from, to);
        took[name]!.push(performance.now() - start);
        expect(reply.statusCode).toBe(201);
      }
      await run("DELETE FROM talk_requests");
    }
    const median = (list: number[]) => list.sort((x, y) => x - y)[Math.floor(list.length / 2)]!.toFixed(2);
    process.stderr.write(String.raw`
`+format("TIME ms", median(took.shown!), median(took.held!)) + "\n");
  });
});
