// T-041 S6a2 (design sections 5 and 12: tests 1, 3 and 4 as far as they are about reads): the list, one request, and the
// asker's own practice state.
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type User } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { seedPracticeCall } from "../test-practice-call.js";

describe.skipIf(skipDbTests)("reading practice requests (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  const enable = (on: boolean) => run("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", on);

  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(async () => { await enable(true); s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  const set = (who: User, assignment: string) => run(`UPDATE accounts SET ${assignment} WHERE id = $1`, who.accountId);
  const bar = (who: User, until: string | null = null) => run(
    "INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, 'practice', $2)", who.accountId, until);
  async function stored(from: User, to: User, over: { status?: string; held?: boolean; age?: string } = {}) {
    const { status = "pending", held = false, age = "1 second" } = over;
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now() - $7::interval, now() - $7::interval + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, status, held, randomUUID(), age);
    return id;
  }
  const get = (url: string, user?: User) => s.send(s.role("read"), "GET", url, user);
  const one = (id: string, user: User) => get(`/v1/talk-requests/${id}`, user);
  const list = async (user: User) => (await get("/v1/talk-requests", user)).json<{ items: TalkRequest[] }>().items;
  const ids = async (user: User) => (await list(user)).map((item) => item.id);
  const state = async (user: User) => (await get("/v1/me/practice", user)).json();
  // A reply without what must differ from one request to the next. How long each request lasts stays: the asker could read
  // off a held one there (F-T-041-2003).
  const bare = (reply: Awaited<ReturnType<typeof get>>) => {
    const headers = Object.entries(reply.headers).filter(([name]) => name !== "date" && name !== "content-length");
    const times = (name: string) => [...reply.body.matchAll(new RegExp(`"${name}":"([^"]+)"`, "g"))]
      .map((found) => Date.parse(found[1]!));
    const made = times("createdAt");
    return JSON.stringify([reply.statusCode, headers, times("expiresAt").map((end, i) => end - made[i]!),
      reply.body.replace(/(treq|acct)_[\w-]+/g, "$1").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time")]);
  };

  // Design section 3: reasons the asker cannot see.
  const HIDDEN: [string, (a: User, b: User) => Promise<unknown>][] = [
    ["B is in a call", async (_, b) => seedPracticeCall(suite.pool, (await people(1))[0]!.accountId, b.accountId)],
    ["B does not receive calls", (_, b) => set(b, "receive_calls = false")],
    ["B has quiet hours", (_, b) => set(b, `quiet_hours = jsonb_build_object('startUtcMinute',
      (extract(hour from now() at time zone 'UTC') * 60)::int, 'endUtcMinute',
      ((extract(hour from now() at time zone 'UTC') * 60)::int + 120) % 1440)`)],
    ["B is barred", (_, b) => bar(b)],
    ["B has no confirmed email", (_, b) => set(b, "email_confirmed_at = NULL")],
    ["B has five open requests", async (_, b) => { for (const other of await people(5)) await stored(other, b); }],
    ["A blocked B's old, closed account", async (a, b) => {
      const [old] = await people(1);
      const line = randomUUID();
      await set(old!, `status = 'closed', closed_at = now(), line_id = '${line}', install_hash = NULL, install_id = NULL`);
      await set(b, `line_id = '${line}'`);
      await run("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", a.accountId, old!.accountId);
    }],
  ];

  // Everything the asker reads about one request that nobody answers.
  async function seenByAsker(hide?: (a: User, b: User) => Promise<unknown>) {
    const [a, b] = await people(2);
    await hide?.(a!, b!);
    const ask = () => s.send(s.role("ask"), "POST", "/v1/talk-requests", a, { kind: "practice", language: "en",
      promptId: "practice_short", to: b!.accountId, idempotencyKey: randomUUID() });
    const made = await ask();
    const id = TalkRequest.parse(made.json()).id;
    const reads = async () => [await one(id, a!), await get("/v1/talk-requests", a), await get("/v1/me/practice", a)];
    const before = [made, ...await reads(), await ask()];
    await run("UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", id);
    const after = [...await reads(), await ask()];
    const held = (await run("SELECT held FROM talk_requests WHERE id = $1", id)).rows[0]!.held as boolean;
    return { held, read: [...before, ...after].map(bare) };
  }

  it.each(HIDDEN)("lets the asker read the same as after no answer when %s", async (_, hide) => {
    const [shown, held] = [await seenByAsker(), await seenByAsker(hide)];
    expect([shown.held, held.held]).toEqual([false, true]);
    expect(held.read).toEqual(shown.read);
  });

  it.each(["pending", "expired", "cancelled", "declined", "withdrawn_call", "withdrawn_block", "withdrawn_closed",
    "withdrawn_staff", "withdrawn_switch"])("never shows a held %s request to the person asked", async (status) => {
    const [a, b, stranger] = await people(3);
    const held = await stored(a!, b!, { status, held: true });
    // B asks A in the meantime: B reads the own request and nothing of the other.
    const own = await stored(b!, a!);
    expect(await ids(b!)).toEqual([own]);
    const replies = [await one(held, b!), await one(held, stranger!), await one(newOpaqueId("treq"), b!)];
    expect(replies[0]!.statusCode).toBe(404);
    expect(replies[0]!.json()).toEqual({ error: "not_found" });
    expect(new Set(replies.map(bare)).size).toBe(1);
    expect((await one(held, a!)).statusCode).toBe(200);
  });

  it.each([["pending", "pending"], ["cancelled", "cancelled"], ["declined", "closed"], ["expired", "closed"],
    ["withdrawn_call", "closed"], ["withdrawn_block", "closed"], ["withdrawn_closed", "closed"],
    ["withdrawn_staff", "closed"], ["withdrawn_switch", "closed"]])(
    "shows a stored %s request to both as %s", async (status, shown) => {
      const [a, b, stranger] = await people(3);
      const id = await stored(a!, b!, { status });
      expect((await one(id, stranger!)).statusCode).toBe(404);
      const [mine, theirs] = [await one(id, a!), await one(id, b!)];
      expect(TalkRequest.parse(mine.json())).toMatchObject({ id, status: shown, requester: a!.accountId });
      expect(theirs.json()).toEqual(mine.json());
      expect(mine.headers["cache-control"]).toBe("private, no-store");
      expect([await ids(a!), await ids(b!)]).toEqual(status === "pending" ? [[id], [id]] : [[], []]);
    });

  it("lists my open requests and those shown to me, oldest first, and nothing of other people", async () => {
    const [a, b, c, d] = await people(4);
    const fromB = await stored(b!, a!, { age: "3 seconds" });
    const mine = await stored(a!, c!, { age: "2 seconds" });
    const fromD = await stored(d!, a!, { age: "1 second" });
    await stored(c!, d!);
    const reply = await get("/v1/talk-requests", a);
    expect(reply.headers["cache-control"]).toBe("private, no-store");
    expect(reply.json<{ items: unknown[] }>().items.map((item) => TalkRequest.parse(item).id)).toEqual([fromB, mine, fromD]);
  });

  it("lists an accepted request for both only while its call runs, and reads it by id afterwards too", async () => {
    const [a, b, c, stranger] = await people(4);
    const ended = await seedPracticeCall(suite.pool, c!.accountId, a!.accountId,
      { state: "ended", endedAt: new Date(), endKind: "hangup" });
    const running = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId);
    for (const id of [ended.requestId, running.requestId]) expect((await one(id, stranger!)).statusCode).toBe(404);
    for (const user of [a!, b!]) {
      expect(await list(user)).toMatchObject([{ id: running.requestId, status: "accepted", callId: running.callId }]);
    }
    expect(await list(c!)).toEqual([]);
    expect((await one(ended.requestId, a!)).json()).toMatchObject({ status: "accepted", callId: ended.callId });
  });

  it("lists at most 200, oldest first: the accepted one stays, then the newest", async () => {
    const [b, other] = await people(2);
    const running = await seedPracticeCall(suite.pool, other!.accountId, b!.accountId);
    await run(`INSERT INTO accounts (id, handle, declared_adult, terms_version, status)
      SELECT 'acct_many' || lpad(n::text, 18, '0'), 'many' || n, true, '2026-12-16', 'active' FROM generate_series(1, 201) n`);
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
      SELECT 'treq_many' || lpad(n::text, 18, '0'), 'practice', 'acct_many' || lpad(n::text, 18, '0'), $1, 'en',
        'practice_short', gen_random_uuid()::text, now() + n * interval '1 millisecond', now() + interval '1 minute'
      FROM generate_series(1, 201) n`, b!.accountId);
    const many = (n: number) => `treq_many${String(n).padStart(18, "0")}`;
    const got = await ids(b!);
    expect([got.length, got[0], got[1], got.at(-1)]).toEqual([200, running.requestId, many(3), many(201)]);
  });

  it("opens no list or request to a write or a row lock: all three reads work read-only", async () => {
    const [a, b, c] = await people(3);
    const id = await stored(a!, b!);
    await seedPracticeCall(suite.pool, c!.accountId, b!.accountId);
    const role = s.role("readonly");
    role.pool.on("connect", (client) => { void client.query("SET default_transaction_read_only = on"); });
    for (const url of ["/v1/talk-requests", `/v1/talk-requests/${id}`, "/v1/me/practice"]) {
      for (const user of [a!, b!]) expect([url, (await s.send(role, "GET", url, user)).statusCode]).toEqual([url, 200]);
    }
    // The control: the same connections refuse a row lock.
    await expect(role.pool.query("SELECT 1 FROM talk_requests FOR SHARE")).rejects.toThrow(/read-only/);
  });

  it("answers a badly formed id with 401 without a sign-in and 400 with one", async () => {
    const [a] = await people(1);
    const statuses = [await get("/v1/talk-requests/x"), await get("/v1/talk-requests/x", a)].map((reply) => reply.statusCode);
    expect(statuses).toEqual([401, 400]);
  });

  // No sweep yet, or none since the time was over: only a stored end reads `closed`.
  it("reads a request whose time is over as pending until its end is stored", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, { age: "2 minutes" });
    for (const user of [a!, b!]) {
      expect((await one(id, user)).json()).toMatchObject({ status: "pending" });
      expect(await ids(user)).toEqual([id]);
    }
  });

  it("answers 401 without a sign-in on all three, not to be stored", async () => {
    for (const url of ["/v1/talk-requests", `/v1/talk-requests/${newOpaqueId("treq")}`, "/v1/me/practice"]) {
      const reply = await get(url);
      expect([reply.statusCode, reply.headers["cache-control"]], url).toEqual([401, "private, no-store"]);
    }
  });

  it("says ready, practice_off or email_not_confirmed, the switch and the bar first", async () => {
    const [a, b, c] = await people(3);
    const reply = await get("/v1/me/practice", a);
    expect([reply.json(), reply.headers["cache-control"]]).toEqual([{ state: "ready" }, "private, no-store"]);
    await set(a!, "profile_set = false, receive_calls = false");
    expect(await state(a!)).toEqual({ state: "ready" });
    await set(b!, "email_confirmed_at = NULL");
    expect(await state(b!)).toEqual({ state: "email_not_confirmed" });
    await bar(b!);
    expect(await state(b!)).toEqual({ state: "practice_off" });
    await bar(c!, "2000-01-01T00:00:00Z");
    expect(await state(c!)).toEqual({ state: "ready" });
    await enable(false);
    // The switch of the other kind is not this one.
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'open'");
    expect(await state(a!)).toEqual({ state: "practice_off" });
    await run("UPDATE call_kind_switches SET enabled = false WHERE kind = 'open'");
  });
});
