// T-053 K2c, without a database: how often the listener tries, what waits for it, and that a heard decision starts no pass
// on top of a running one.
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MUST_END_INTERVAL_MS, startMustEnd } from "../calls/must-end.js";
import { Delivery } from "../delivery.js";
import type { Services } from "../services.js";
import { endedListener } from "./tell.js";

afterEach(() => { vi.useRealTimers(); });

describe("the listener for what a decision ended", () => {
  // A pool that fails `failures` times to give a connection, then gives one that finds no rows.
  function poolThatFails(failures: number) {
    const asked: number[] = [];
    const client = { query: async () => ({ rows: [] }), release: () => undefined, on: () => undefined,
      removeListener: () => undefined };
    const pool = { connect: async () => {
      asked.push(Date.now());
      if (asked.length <= failures) throw new Error("timeout exceeded when trying to connect");
      return client;
    } } as unknown as Pool;
    return { pool, asked };
  }

  it("tries three times with pauses, warns once, and goes on to the next message", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { pool, asked } = poolThatFails(3);
    const dropped = vi.fn();
    const decided = vi.fn();
    const heard = endedListener(pool, new Delivery(undefined, dropped), decided);
    const began = performance.now();
    void heard("friend:freq_one");
    await heard("decided");
    expect(performance.now() - began).toBeGreaterThan(1_100);
    expect([asked.length, dropped.mock.calls.length, decided.mock.calls.length]).toEqual([3, 1, 1]);
    await heard("talk:treq_two");
    expect([asked.length, dropped.mock.calls.length]).toEqual([4, 1]);
  });

  // F-T-053-289: a call must not end before the event of the request that was said ahead of the decision.
  it("acts on a decision only after what was said ahead of it is told", async () => {
    const { pool } = poolThatFails(0);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const slow = { connect: async () => { await gate; return pool.connect(); } } as unknown as Pool;
    const decided = vi.fn();
    const heard = endedListener(slow, new Delivery(undefined), decided);
    void heard("friend:freq_one");
    const after = heard("decided");
    await new Promise((resolve) => setImmediate(resolve));
    expect(decided).not.toHaveBeenCalled();
    open();
    await after;
    expect(decided).toHaveBeenCalledTimes(1);
  });

  it("says nothing of a read that a later try got", async () => {
    const { pool, asked } = poolThatFails(2);
    const dropped = vi.fn();
    await endedListener(pool, new Delivery(undefined, dropped))("friend:freq_one");
    expect([asked.length, dropped.mock.calls.length]).toEqual([3, 0]);
  });
});

describe("a pass of the must-end loop on a heard decision", () => {
  function loop() {
    const lists: (() => void)[] = [];
    const pool = { query: () => new Promise((resolve) => { lists.push(() => resolve({ rows: [] })); }) };
    return { lists, loop: startMustEnd({ pool, config: { FRIEND_CALLS_ENABLED: true } } as unknown as Services, () => undefined) };
  }
  const settled = () => new Promise((resolve) => setImmediate(resolve));

  it("runs at once, and once more after a running one, never on top of it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { lists, loop: must } = loop();
    must.now();
    expect(lists).toHaveLength(1);
    must.now();
    must.now();
    vi.advanceTimersByTime(MUST_END_INTERVAL_MS);
    expect(lists).toHaveLength(1);
    lists[0]!();
    await settled();
    expect(lists).toHaveLength(2);
    lists[1]!();
    await settled();
    expect(lists).toHaveLength(2);
    vi.advanceTimersByTime(MUST_END_INTERVAL_MS); // the ordinary turn stays
    expect(lists).toHaveLength(3);
    lists[2]!();
    await must.close();
  });

  it("starts nothing once it is closing", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { lists, loop: must } = loop();
    must.now();
    must.now();
    const closed = must.close();
    lists[0]!();
    await closed;
    must.now();
    await settled();
    expect(lists).toHaveLength(1);
  });
});
