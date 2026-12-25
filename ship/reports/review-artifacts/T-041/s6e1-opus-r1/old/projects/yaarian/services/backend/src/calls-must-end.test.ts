// T-041 S5c1 (design t041-s5-design.md sections 2, 4 and 8, tests 6, 7 and 8): the loop that ends every call that may
// not go on. The passes are run here by hand; the app's own timer is in calls-must-end-app.test.ts.
import type { Pool, PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { mustEndPasses, startMustEnd } from "./calls/must-end.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-041 S5c1 the loop ends what may not go on (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let limit: { mockRestore: () => void } | undefined;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    await practiceSwitch(true);
  }, 20_000);
  afterEach(async () => { await practiceSwitch(true); });
  afterAll(async () => { limit?.mockRestore(); await app?.close(); await suite?.close(); }, 20_000);

  const sent: Array<{ to: string; type?: string; callId?: string; reason?: string }> = [];
  // LiveKit never answers: a pass that waits for it does not end.
  const silent = new Proxy({}, { get: () => () => new Promise(() => undefined) }) as Services["media"];
  const services = (pool: Pool) => ({ pool, config: suite.config, media: silent, warnRoomCleanup: () => undefined, delivery: {
    event: async (accounts: string[], body: object) => { sent.push(...accounts.map((to) => ({ to, ...body }))); },
    standard: () => undefined,
  } }) as unknown as Services;
  const passes = (pool: Pool = suite.pool, signal = new AbortController().signal) => mustEndPasses(services(pool), signal);
  const pass = (pool?: Pool) => passes(pool)();

  const row = async (call: TestCall) => (await suite.pool.query<{ state: string; end_kind: string | null }>(
    "SELECT state, end_kind FROM calls WHERE id = $1", [call.id])).rows[0]!;
  const told = (call: TestCall) => sent.filter((event) => event.callId === call.id)
    .map(({ to, type, reason }) => `${to === call.caller.accountId ? "caller" : "callee"} ${type}${reason ? ` ${reason}` : ""}`).sort();
  // A closed account also has its time and line, and no install id (migration 029).
  const status = (who: Person, word: string) => suite.pool.query(`UPDATE accounts SET status = $2::text,
    closed_at = CASE WHEN $2::text = 'closed' THEN clock_timestamp() END,
    line_id = CASE WHEN $2::text = 'closed' THEN gen_random_uuid() ELSE line_id END,
    install_hash = CASE WHEN $2::text = 'closed' THEN NULL ELSE install_hash END WHERE id = $1`, [who.accountId, word]);
  const child = (who: Person) => suite.pool.query("UPDATE accounts SET declared_adult = false WHERE id = $1", [who.accountId]);
  // The rows only: the block route would end the call itself.
  const blocked = (by: Person, other: Person) => suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [by.accountId, other.accountId]);
  const restrict = (who: Person, minutes: number | null = null, kind = "practice") => suite.pool.query(`INSERT INTO call_kind_restrictions
    VALUES ($1, $2, clock_timestamp() + $3 * interval '1 minute')`, [who.accountId, kind, minutes]);
  async function practiceSwitch(on: boolean) {
    await suite.pool.query("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [on]);
  }

  // Test 6. A ring shows who ended it: the callee declines, the caller cancels.
  it.each([
    ["the callee blocked", "declined", (c: TestCall) => blocked(c.callee, c.caller)],
    ["the caller blocked", "cancelled", (c: TestCall) => blocked(c.caller, c.callee)],
    ["both blocked each other", "cancelled", async (c: TestCall) => { await blocked(c.callee, c.caller); await blocked(c.caller, c.callee); }],
    ["the callee is suspended", "declined", (c: TestCall) => status(c.callee, "suspended")],
    ["the caller is banned", "cancelled", (c: TestCall) => status(c.caller, "banned")],
    ["the callee is not declared adult", "declined", (c: TestCall) => child(c.callee)],
    ["the callee's account is closed", "declined", (c: TestCall) => status(c.callee, "closed")],
    ["both are suspended", "cancelled", async (c: TestCall) => { await status(c.callee, "suspended"); await status(c.caller, "suspended"); }],
    ["the callee blocked a suspended caller", "declined", async (c: TestCall) => { await status(c.caller, "suspended"); await blocked(c.callee, c.caller); }],
  ] as const)("a ring ends when %s: %s", async (_name, state, cause) => {
    const call = await people.friendCall("ringing");
    await cause(call);
    await pass();
    expect((await row(call)).state).toBe(state);
    await expect.poll(() => told(call)).toEqual([`callee call.${state}`, `caller call.${state}`]);
  });

  // The stored cause shows which line of the query counted, and the reason whether it concerns a person.
  it.each([
    ["the callee blocked", "blocked", "hangup", (c: TestCall) => blocked(c.callee, c.caller)],
    ["the caller blocked", "blocked", "hangup", (c: TestCall) => blocked(c.caller, c.callee)],
    ["the caller is suspended", "staff", "hangup", (c: TestCall) => status(c.caller, "suspended")],
    ["the callee is banned", "staff", "hangup", (c: TestCall) => status(c.callee, "banned")],
    ["the callee's account is closed", "hangup", "hangup", (c: TestCall) => status(c.callee, "closed")],
    ["the caller is restricted until cleared", "staff", "hangup", (c: TestCall) => restrict(c.caller)],
    ["the callee is restricted for a while", "staff", "hangup", (c: TestCall) => restrict(c.callee, 60)],
    ["the kind is switched off", "staff", "ended", () => practiceSwitch(false)],
    ["a closed account beside a restriction", "hangup", "hangup", async (c: TestCall) => { await restrict(c.caller); await status(c.callee, "closed"); }],
    ["a restriction while the kind is off", "staff", "hangup", async (c: TestCall) => { await practiceSwitch(false); await restrict(c.callee); }],
    ["a block beside a suspension", "blocked", "hangup", async (c: TestCall) => { await status(c.caller, "suspended"); await blocked(c.caller, c.callee); }],
  ] as const)("a practice call ends when %s, as %s", async (_name, endKind, reason, cause) => {
    const call = await people.practiceCall();
    await cause(call);
    await pass();
    expect(await row(call)).toEqual({ state: "ended", end_kind: endKind });
    await expect.poll(() => told(call)).toEqual([`callee call.ended ${reason}`, `caller call.ended ${reason}`]);
  });

  it("calls that may go on stay: no consent, no friendship, a past or other restriction, blocks of other people", async () => {
    const [ringing, friend] = [await people.friendCall("ringing"), await people.friendCall("accepted")];
    await suite.pool.query("DELETE FROM consents WHERE friendship_id = ANY($1)", [[ringing.friendshipId, friend.friendshipId]]);
    await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [friend.friendshipId]);
    await restrict(friend.caller);
    const [past, other, third] = [await people.practiceCall(), await people.practiceCall(), await people.person()];
    await restrict(past.caller, -1);
    await restrict(other.callee, null, "open");
    await blocked(other.caller, third);
    await blocked(third, other.callee);
    await pass();
    for (const call of [friend, past, other]) expect((await row(call)).state).toBe("accepted");
    expect((await row(ringing)).state).toBe("ringing");
    // The practice switch concerns practice calls only.
    await practiceSwitch(false);
    await pass();
    expect([(await row(friend)).state, (await row(ringing)).state]).toEqual(["accepted", "ringing"]);
  });

  it("an open call is not ended by the practice rules: it has no deadline and ends as lost, never as staff", async () => {
    const call = await people.practiceCall({ kind: "open" });
    await pass(); // its switch is off
    expect((await row(call)).state).toBe("accepted");
    await status(call.caller, "suspended");
    await pass();
    expect(await row(call)).toEqual({ state: "ended", end_kind: "lost" });
  });

  // The loop's pool, with `between` run once, right after its first statement that holds `at`.
  function hooked(at: string, between: () => Promise<unknown>): Pool {
    let done = false;
    const after = <T extends Pool | PoolClient>(target: T) => async (...args: unknown[]) => {
      const result = await (target.query as (...all: unknown[]) => Promise<unknown>).apply(target, args);
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
      if (!done && text.includes(at)) { done = true; await between(); }
      return result;
    };
    return { query: after(suite.pool), connect: async () => {
      const client = await suite.pool.connect();
      return Object.assign(Object.create(client) as PoolClient, { query: after(client) });
    } } as unknown as Pool;
  }

  // Test 7: what the list saw may be gone, or be another thing, once the locks are held.
  it("a cause that is gone under the locks ends nothing", async () => {
    const call = await people.practiceCall();
    await status(call.caller, "suspended");
    await pass(hooked("FOR UPDATE", () => status(call.caller, "active")));
    expect((await row(call)).state).toBe("accepted");
  });

  it("a cause that changed under the locks counts as it is then", async () => {
    const call = await people.practiceCall();
    await status(call.caller, "suspended");
    await pass(hooked("FOR UPDATE", async () => { await blocked(call.callee, call.caller); await status(call.caller, "active"); }));
    expect(await row(call)).toEqual({ state: "ended", end_kind: "blocked" });
    // The person too: a ring shows who it is now. On the app's own pool, since another one delivers no event; the change
    // comes right after the list.
    const ring = await people.friendCall("ringing");
    await status(ring.caller, "suspended");
    const query = suite.pool.query.bind(suite.pool) as (...args: unknown[]) => Promise<unknown>;
    const spy = vi.spyOn(suite.pool, "query").mockImplementationOnce((async (...args: unknown[]) => {
      const listed = await query(...args);
      await status(ring.callee, "suspended");
      await status(ring.caller, "active");
      return listed;
    }) as never);
    try { await pass(); } finally { spy.mockRestore(); }
    expect((await row(ring)).state).toBe("declined");
    await expect.poll(() => told(ring)).toEqual(["callee call.declined", "caller call.declined"]);
  });

  it("a call that ended after the list is left alone", async () => {
    const call = await people.practiceCall();
    await status(call.caller, "suspended");
    await pass(hooked("LATERAL", async () => { await people.action(call.callee, call.id, "end"); }));
    expect(await row(call)).toEqual({ state: "ended", end_kind: "hangup" });
  });

  // Test 8. Two calls to end, in the order the list takes them.
  const two = async () => {
    const calls = [await people.practiceCall(), await people.practiceCall()].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const call of calls) await status(call.caller, "suspended");
    return calls as [TestCall, TestCall];
  };

  // F-T-041-1343: the second look is at its own call only, also when another one still has to end.
  it("a cause that is gone under the locks ends nothing, beside a call that must end", async () => {
    const [spared, due] = await two();
    await pass(hooked("FOR UPDATE", () => status(spared.caller, "active")));
    expect([(await row(spared)).state, (await row(due)).state]).toEqual(["accepted", "ended"]);
  });
  // Every write to these calls fails.
  const failing = async (ids: string[]) => {
    await suite.pool.query(`CREATE TABLE failing AS SELECT unnest($1::text[]) AS id`, [ids]);
    await suite.pool.query(`CREATE FUNCTION fail_listed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF EXISTS (SELECT 1 FROM failing WHERE id = OLD.id) THEN RAISE EXCEPTION 'failing'; END IF; RETURN NEW; END $$`);
    await suite.pool.query("CREATE TRIGGER fail_listed BEFORE UPDATE ON calls FOR EACH ROW EXECUTE FUNCTION fail_listed()");
    return async () => { await suite.pool.query("DROP TRIGGER fail_listed ON calls; DROP FUNCTION fail_listed; DROP TABLE failing"); };
  };

  it("a held row is skipped without a failure, the next one ends in the same pass, and the held one comes again", async () => {
    const [held, free] = await two();
    const client = await suite.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [held.id]);
      await pass();
      expect([(await row(held)).state, (await row(free)).state]).toEqual(["accepted", "ended"]);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    await pass();
    expect((await row(held)).state).toBe("ended");
  });

  it("one call that fails does not stop the next one, and the pass reports it", async () => {
    const [bad, good] = await two();
    const repair = await failing([bad.id]);
    await expect(pass()).rejects.toThrow("failing");
    expect([(await row(bad)).state, (await row(good)).state]).toEqual(["accepted", "ended"]);
    await repair();
    await pass();
    expect((await row(bad)).state).toBe("ended");
  });

  // More calls than one page of the list: their ids in the list's order, and which of them still live.
  const many = async (count: number) => {
    const calls: TestCall[] = [];
    for (let n = 0; n < count; n++) calls.push(await people.practiceCall());
    const ids = (await suite.pool.query<{ id: string }>("SELECT id FROM calls WHERE id = ANY($1) ORDER BY id",
      [calls.map((call) => call.id)])).rows.map((found) => found.id);
    const live = async () => (await suite.pool.query<{ id: string }>("SELECT id FROM calls WHERE id = ANY($1) AND state = 'accepted' ORDER BY id",
      [ids])).rows.map((found) => found.id);
    const suspend = () => suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = ANY($1)",
      [calls.map((call) => call.caller.accountId)]);
    return { ids, live, suspend };
  };
  // The loop's pool. It counts its lists, its connections and the most it held at once; once `down`, every use fails.
  function watched(released: (connects: number) => void = () => undefined) {
    const seen = { lists: 0, connects: 0, most: 0, down: false };
    let held = 0;
    const take = () => {
      if (seen.down) throw new Error("database down");
      seen.most = Math.max(seen.most, ++held);
    };
    const pool = { query: async (text: string, values: unknown[]) => {
      seen.lists++;
      take();
      try { return await suite.pool.query(text, values); } finally { held--; }
    }, connect: async () => {
      take();
      seen.connects++;
      const client = await suite.pool.connect();
      return Object.assign(Object.create(client) as PoolClient, { query: client.query.bind(client),
        release: () => { held--; client.release(); released(seen.connects); } });
    } } as unknown as Pool;
    return { pool, seen };
  }

  it("one pass ends 51 calls, over three pages, with one connection at a time", async () => {
    const { live } = await many(51);
    await practiceSwitch(false);
    const { pool, seen } = watched();
    await pass(pool);
    expect(await live()).toEqual([]);
    expect(seen.most).toBe(1);
  });

  it("a failing call and a held row are tried once in a pass and keep nobody out", async () => {
    const { ids, live, suspend } = await many(27);
    await suspend();
    const repair = await failing([ids[0]!]);
    const client = await suite.pool.connect();
    const { pool, seen } = watched();
    try {
      await client.query("BEGIN");
      await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [ids[24]]); // the last of the first page
      await expect(pass(pool)).rejects.toThrow("failing");
      expect([await live(), seen.connects]).toEqual([[ids[0], ids[24]], 27]);
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await repair();
    }
    await pass();
    expect(await live()).toEqual([]);
  });

  it("25 calls that fail do not keep a 26th out of their pass, and the next pass starts at the beginning", async () => {
    const { ids, live, suspend } = await many(26);
    await suspend();
    const repair = await failing(ids.slice(0, 25));
    const next = passes();
    await expect(next()).rejects.toThrow();
    expect(await live()).toEqual(ids.slice(0, 25));
    await repair();
    await next();
    expect(await live()).toEqual([]);
  });

  it.each([
    ["a stop", (stop: AbortController) => stop.abort(), "fulfilled"],
    ["a database that is down", (_stop: AbortController, seen: { down: boolean }) => { seen.down = true; }, "rejected"],
  ] as const)("%s between two pages ends the pass with no further call", async (name, between, outcome) => {
    const { ids, live, suspend } = await many(26);
    await suspend();
    const stop = new AbortController();
    const { pool, seen } = watched((connects) => { if (connects === 25) between(stop, seen); });
    const [result] = await Promise.allSettled([passes(pool, stop.signal)()]);
    expect(result!.status).toBe(outcome);
    expect([await live(), seen.connects, seen.lists]).toEqual([[ids[25]], 25, name === "a stop" ? 1 : 2]);
    await pass();
  });

  // A pass may now take longer than the timer's interval.
  it("never two passes at once: a tick during a pass begins none", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let lists = 0;
    let finish = () => {};
    const held = new Promise<void>((resolve) => { finish = resolve; });
    const loop = startMustEnd(services({ query: async () => { lists++; await held; return { rows: [] }; } } as unknown as Pool),
      () => undefined);
    try {
      vi.advanceTimersByTime(9_000);
      expect(lists).toBe(1);
      finish();
      await new Promise((resolve) => setImmediate(resolve));
      vi.advanceTimersByTime(3_000);
      expect(lists).toBe(2);
    } finally {
      finish();
      await loop.close();
      vi.useRealTimers();
    }
  });

  // `later` must hold also where the usual expiry ends the call first.
  it("with LiveKit silent a pass ends, also for a call whose time is over and a ring that ran out", async () => {
    const over = await people.practiceCall({ createdAt: new Date(Date.now() - 120_000), acceptedAt: new Date(Date.now() - 90_000),
      plannedEndAt: new Date(Date.now() - 1_000) });
    const [healthy, ring] = [await people.practiceCall(), await people.friendCall("ringing")];
    await people.ringOut(suite.pool, ring.id);
    for (const call of [over, healthy, ring]) await status(call.caller, "suspended");
    await pass();
    expect(await row(over)).toEqual({ state: "ended", end_kind: "time_up" });
    expect([(await row(healthy)).state, (await row(ring)).state]).toEqual(["ended", "expired"]);
    expect((await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = ANY($1)", [[over.id, healthy.id, ring.id]])).rowCount).toBe(3);
  });

  it("after the stop no new call is begun", async () => {
    const [first, second] = await two();
    const stop = new AbortController();
    await passes(hooked("FOR UPDATE", async () => stop.abort()), stop.signal)();
    expect([(await row(first)).state, (await row(second)).state]).toEqual(["ended", "accepted"]);
    await passes(suite.pool, stop.signal)();
    expect((await row(second)).state).toBe("accepted");
    await pass();
  });

  // F-T-041-1223.
  it("a pass that hangs is never joined by a second one, and the close waits for it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let asked = 0;
      let answer: (list: { rows: [] }) => void = () => undefined;
      const hanging = { query: () => { asked++; return new Promise((resolve) => { answer = resolve; }); } } as unknown as Pool;
      const loop = startMustEnd(services(hanging), () => undefined);
      vi.advanceTimersByTime(30_000);
      let closed = false;
      const closing = loop.close().then(() => { closed = true; });
      await new Promise((resolve) => setImmediate(resolve));
      expect([asked, closed]).toEqual([1, false]);
      answer({ rows: [] });
      await closing;
    } finally {
      vi.useRealTimers();
    }
  });

  it("a kind whose switch row is missing counts as off; a friend call does not care", async () => {
    const [practice, friend] = [await people.practiceCall(), await people.friendCall("accepted")];
    await suite.pool.query("DELETE FROM call_kind_switches WHERE kind = 'practice'");
    try {
      await pass();
      expect(await row(practice)).toEqual({ state: "ended", end_kind: "staff" });
      expect((await row(friend)).state).toBe("accepted");
    } finally {
      await suite.pool.query("INSERT INTO call_kind_switches (kind, enabled) VALUES ('practice', true)");
    }
  });
});
