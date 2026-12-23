// REVIEW T-041 S5c1: causes the author's table does not name, forced orders beside each other writer, and the timer.
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses, startMustEnd } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type Person, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

type Hook = { at: string; run: (pid: number) => Promise<void> } | undefined;

describe("review S5c1", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let plain: Pool;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let deadlocks = 0;
  const events = vi.spyOn(Delivery.prototype, "event");
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  // One hook for the requests' pool and one for the loop's: run once, right after the first statement that holds `at`.
  const hooks: { requests: Hook; loop: Hook } = { requests: undefined, loop: undefined };

  function wrapped(pool: Pool, which: "requests" | "loop"): Pool {
    const connect = pool.connect.bind(pool) as () => Promise<PoolClient>;
    return new Proxy(pool, { get(target, key) {
      if (key !== "connect") { const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value; }
      return async () => {
        const client = await connect();
        const query = async (...args: unknown[]) => {
          const result = await (client.query as (...all: unknown[]) => Promise<unknown>).apply(client, args);
          const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
          const hook = hooks[which];
          if (hook && text.includes(hook.at)) {
            hooks[which] = undefined;
            await hook.run((client as unknown as { processID: number }).processID);
          }
          return result;
        };
        return Object.assign(Object.create(client) as PoolClient, { query });
      };
    } });
  }

  let services: Services;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    plain = createAppPool(suite.config.DATABASE_URL, 6);
    plain.on("connect", (client) => {
      (client as unknown as { connection: NodeJS.EventEmitter }).connection
        .on("errorMessage", (message: { code?: string }) => { if (message.code === "40P01") deadlocks++; });
    });
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    const both = wrapped(plain, "requests"); // one object: the delivery queue is found by the pool
    app = buildApp({ config, pool: both, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, plain);
    services = { pool: both, config, delivery: new Delivery(undefined), media: idleMedia,
      warnRoomCleanup: () => undefined } as unknown as Services;
    await plain.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  });
  beforeEach(() => { hooks.requests = undefined; hooks.loop = undefined; });
  afterAll(async () => { events.mockRestore(); limit.mockRestore(); await app?.close(); await plain?.end(); await suite?.close(); });

  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const row = async (call: TestCall) => (await plain.query<{ state: string; end_kind: string | null }>(
    "SELECT state, end_kind FROM calls WHERE id = $1", [call.id])).rows[0]!;
  const told = (call: TestCall) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id
    && ["call.ended", "call.cancelled", "call.declined", "call.expired"].includes(body.type))
    .flatMap(([accounts, body]) => accounts.map((to) => `${to === call.caller.accountId ? "caller" : "callee"} ${body.type}${"reason" in body ? ` ${body.reason}` : ""}`)).sort();
  const suspend = (who: Person) => plain.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [who.accountId]);

  it("a kind whose switch row is missing counts as off; friend calls do not care", async () => {
    const [practice, friend] = [await people.practiceCall(), await people.friendCall("accepted")];
    await plain.query("DELETE FROM call_kind_switches WHERE kind = 'practice'");
    try {
      await pass();
      expect(await row(practice)).toEqual({ state: "ended", end_kind: "staff" });
      expect((await row(friend)).state).toBe("accepted");
    } finally {
      await plain.query("INSERT INTO call_kind_switches (kind, enabled) VALUES ('practice', true)");
    }
  });

  it("a practice call with neither email confirmed, and a third person suspended, goes on", async () => {
    const [call, third] = [await people.practiceCall(), await people.person()];
    expect((await plain.query("SELECT 1 FROM accounts WHERE id = ANY($1) AND email_confirmed_at IS NULL",
      [[call.caller.accountId, call.callee.accountId]])).rowCount).toBe(2);
    await suspend(third);
    await plain.query("INSERT INTO blocks VALUES ($1, $2)", [third.accountId, call.caller.accountId]);
    await pass();
    expect((await row(call)).state).toBe("accepted");
  });

  it("an accepted friend call ends for each account cause, without an end kind", async () => {
    for (const [sql, side] of [["status = 'suspended'", "caller"], ["status = 'banned'", "callee"], ["declared_adult = false", "caller"]] as const) {
      const call = await people.friendCall("accepted");
      await plain.query(`UPDATE accounts SET ${sql} WHERE id = $1`, [call[side].accountId]);
      await pass();
      expect(await row(call)).toEqual({ state: "ended", end_kind: null });
      await expect.poll(() => told(call)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);
    }
  });

  // Forced orders. `waiting` holds the first writer inside its transaction until the second waits on it.
  const waiting = (second: () => Promise<unknown>) => {
    let running: Promise<unknown> | undefined;
    return { get running() { return running; }, run: async (pid: number) => {
      running = second().then((value) => value, (error: unknown) => error);
      for (let tries = 0; tries < 400; tries++) {
        if ((await plain.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error("the second one never waited");
    } };
  };
  const reply = async (sent: PromiseLike<{ statusCode: number }>) => (await sent).statusCode;
  const once = (call: TestCall, state: string) => [`callee call.${state}`, `caller call.${state}`];

  it("hang-up first, the loop waits; then the loop first, the hang-up waits", async () => {
    const a = await people.practiceCall();
    await suspend(a.caller);
    const loop = waiting(pass);
    hooks.requests = { at: "UPDATE calls SET state = 'ended'", run: loop.run };
    expect([200, 503]).toContain(await reply(people.action(a.callee, a.id, "end")));
    expect(await loop.running).toBeUndefined();
    expect(await row(a)).toEqual({ state: "ended", end_kind: "hangup" });
    await expect.poll(() => told(a)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);

    const b = await people.practiceCall();
    await suspend(b.caller);
    const hangUp = waiting(() => reply(people.action(b.callee, b.id, "end")));
    hooks.requests = { at: "UPDATE calls SET state = 'ended'", run: hangUp.run };
    await pass();
    expect([200, 503]).toContain(await hangUp.running);
    expect(await row(b)).toEqual({ state: "ended", end_kind: "staff" });
    await expect.poll(() => told(b)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);
  });

  it("accept first, the loop waits; then the loop first, the accept waits", async () => {
    const a = await people.friendCall("ringing");
    const loop = waiting(async () => { await suspend(a.caller); await pass(); });
    hooks.requests = { at: "state = 'accepted'", run: loop.run };
    const status = await reply(people.action(a.callee, a.id, "accept"));
    await loop.running;
    process.stdout.write(`ACCEPT first: reply ${status}, row ${JSON.stringify(await row(a))}\n`);
    await pass();
    expect((await row(a)).state).toBe("ended");
    await expect.poll(() => told(a)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);

    const b = await people.friendCall("ringing");
    await suspend(b.caller);
    const accept = waiting(() => reply(people.action(b.callee, b.id, "accept")));
    hooks.requests = { at: "UPDATE calls SET state = $2", run: accept.run };
    await pass();
    expect(await accept.running).toBe(409);
    expect((await row(b)).state).toBe("cancelled");
    await expect.poll(() => told(b)).toEqual(once(b, "cancelled"));
  });

  it("block first, the loop waits; then the loop first, the block waits", async () => {
    const a = await people.practiceCall();
    await suspend(a.caller);
    const loop = waiting(pass);
    hooks.requests = { at: "INSERT INTO blocks", run: loop.run };
    expect([204, 503]).toContain(await reply(people.block(a.callee, a.caller)));
    expect(await loop.running).toBeUndefined();
    expect(await row(a)).toEqual({ state: "ended", end_kind: "blocked" });
    await expect.poll(() => told(a)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);

    const b = await people.practiceCall();
    await suspend(b.caller);
    const block = waiting(() => reply(people.block(b.callee, b.caller)));
    hooks.requests = { at: "UPDATE calls SET state = 'ended'", run: block.run };
    await pass();
    expect([204, 503]).toContain(await block.running);
    expect(await row(b)).toEqual({ state: "ended", end_kind: "staff" });
    await expect.poll(() => told(b)).toEqual(["callee call.ended hangup", "caller call.ended hangup"]);
  });

  it("the ring sweep first, the loop waits; then the loop first, the sweep skips the row", async () => {
    const a = await people.friendCall("ringing");
    await people.ringOut(plain, a.id);
    // The delivery of the ring still takes the row for a moment, and the sweep would then skip it (SKIP LOCKED).
    await new Promise((resolve) => setTimeout(resolve, 400));
    await suspend(a.caller);
    const loop = waiting(pass);
    hooks.requests = { at: "SET state = 'expired'", run: loop.run };
    await expireRingingCalls(services);
    expect(await loop.running).toBeUndefined();
    expect((await row(a)).state).toBe("expired");
    await expect.poll(() => told(a)).toEqual(once(a, "expired"));

    const b = await people.friendCall("ringing");
    await people.ringOut(plain, b.id);
    await suspend(b.caller);
    hooks.requests = { at: "SET state = 'expired'", run: async () => { await expireRingingCalls(services); } };
    await pass();
    expect((await row(b)).state).toBe("expired");
    await expect.poll(() => told(b)).toEqual(once(b, "expired"));
    expect(deadlocks).toBe(0);
  });

  it("many calls when the switch goes off: how many passes, and how long each", async () => {
    const calls: TestCall[] = [];
    for (let n = 0; n < 80; n++) calls.push(await people.practiceCall());
    await plain.query("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
    try {
      const next = mustEndPasses(services, new AbortController().signal);
      const live = async () => Number((await plain.query("SELECT count(*) AS n FROM calls WHERE id = ANY($1) AND state = 'accepted'",
        [calls.map((call) => call.id)])).rows[0].n);
      const seen: string[] = [];
      while (await live()) {
        const started = performance.now();
        await next();
        seen.push(`${Math.round(performance.now() - started)} ms, ${await live()} left`);
      }
      process.stdout.write(`SWITCH OFF 80 calls: ${seen.length} passes (${seen.join("; ")})\n`);
      expect(seen.length).toBe(4);
    } finally {
      await plain.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    }
  });

  it("a pass that hangs is never joined by a second one, and the close waits for it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let asked = 0;
      let answer = (_rows: { rows: [] }) => {};
      const hanging = { query: () => { asked++; return new Promise<{ rows: [] }>((resolve) => { answer = resolve; }); } } as unknown as Pool;
      let failures = 0;
      const loop = startMustEnd({ ...services, pool: hanging }, () => { failures++; });
      vi.advanceTimersByTime(30_000);
      expect(asked).toBe(1);
      let closed = false;
      const closing = loop.close().then(() => { closed = true; });
      await new Promise((resolve) => setImmediate(resolve));
      expect(closed).toBe(false);
      answer({ rows: [] });
      await closing;
      vi.advanceTimersByTime(30_000);
      expect([asked, failures]).toEqual([1, 0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("without a database each pass reports once and the next tick asks again", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const gone = createAppPool("postgres://nobody:x@127.0.0.1:1/none", 1);
    try {
      let failures = 0;
      const loop = startMustEnd({ ...services, pool: gone }, () => { failures++; });
      vi.advanceTimersByTime(3_000);
      await expect.poll(() => failures).toBe(1);
      vi.advanceTimersByTime(3_000);
      await expect.poll(() => failures).toBe(2);
      await loop.close();
    } finally {
      vi.useRealTimers();
      await gone.end();
    }
  });
});
