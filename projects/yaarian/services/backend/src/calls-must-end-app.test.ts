// T-041 S5c1: the loop inside the app. It runs from its own timer only, its failures are one fixed log code, and a close
// stops it before anything that may wait (F-T-041-862, F-T-041-1082). The loop itself: calls-must-end.test.ts.
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Revocations } from "./auth/revocations.js";
import { idleMedia } from "./pair-lock-harness.js";
import { callPeople } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-041 S5c1 the loop in the app (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 20_000);
  afterAll(async () => { await suite?.close(); }, 20_000);
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const lines: string[] = [];
  const build = () => buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
    maintenance: true, log: (line) => { lines.push(line); } });
  // A promise and the function that keeps it.
  const gate = () => {
    let open = () => {};
    const passed = new Promise<void>((resolve) => { open = resolve; });
    return { open: () => open(), passed };
  };
  // How often the loop has asked for its list. A tick of its timer asks before it returns.
  const lists = () => {
    const spy = vi.spyOn(suite.pool, "query");
    return () => spy.mock.calls.filter(([sql]) => String(sql).includes("AS rank")).length;
  };

  it("the app's own loop ends a call within its interval, and logs a failed pass without an id", async () => {
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    const app = build();
    await app.ready();
    const people = callPeople(app, suite.pool);
    const [bad, good] = [await people.practiceCall(), await people.practiceCall()];
    await suite.pool.query(`CREATE FUNCTION fail_one() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'failing'; END $$`);
    await suite.pool.query(`CREATE TRIGGER fail_one BEFORE UPDATE ON calls FOR EACH ROW WHEN (OLD.id = '${bad.id}')
      EXECUTE FUNCTION fail_one()`);
    try {
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = ANY($1)", [[bad.caller.accountId, good.caller.accountId]]);
      await expect.poll(async () => (await suite.pool.query("SELECT state FROM calls WHERE id = $1", [good.id])).rows[0]?.state,
        { timeout: 15_000 }).toBe("ended");
      await expect.poll(() => lines.filter((line) => line.includes('"call_must_end_failed"')).length, { timeout: 15_000 })
        .toBeGreaterThan(0);
      expect(lines.filter((line) => line.includes(bad.id) || line.includes(good.id))).toEqual([]);
    } finally {
      await suite.pool.query("DROP TRIGGER fail_one ON calls; DROP FUNCTION fail_one");
      await app.close();
    }
  });

  it("no pass at start; a tick asks, and after a close no tick asks, also while a hanging connection holds the close", async () => {
    const [connecting, connected, closeEntered] = [gate(), gate(), gate()];
    vi.spyOn(Revocations.prototype as unknown as { connect: () => Promise<void> }, "connect").mockImplementation(async () => {
      connecting.open();
      await connected.passed;
    });
    const close = Revocations.prototype.close;
    vi.spyOn(Revocations.prototype, "close").mockImplementation(function (this: Revocations) {
      closeEntered.open();
      return close.call(this);
    });
    const asked = lists();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const app = build();
    await app.ready();
    expect(asked()).toBe(0);
    vi.advanceTimersByTime(3_000);
    expect(asked()).toBe(1);
    const person = await callPeople(app, suite.pool).person();
    const socket = app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${person.sessionToken}` } })
      .then((open) => open.terminate(), () => undefined);
    await connecting.passed;
    const closing = app.close();
    try {
      await closeEntered.passed; // the hook before it has run; this one waits for the connection
      vi.advanceTimersByTime(9_000);
      expect(asked()).toBe(1);
    } finally {
      connected.open();
      await closing;
      await socket;
    }
  });

  // close() waits for the onReady hooks, except for one that Fastify gave up on: that one runs on beside the close.
  it("with Redis not answering, a close before the answer leaves the loop unstarted", async () => {
    const [pinged, pong] = [gate(), gate()];
    vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => {
      pinged.open();
      await pong.passed;
      return "PONG";
    });
    const asked = lists();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const app = build();
    const ready = Promise.resolve(app.ready()).then(() => "ready", () => "given up");
    await pinged.passed;
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await ready).toBe("given up");
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await app.close();
    pong.open();
    await new Promise((resolve) => setImmediate(resolve));
    vi.advanceTimersByTime(9_000);
    expect(asked()).toBe(0);
  });
});
