// T-029 S2b-3 round 1 (#155): the notice queue on its own, with no database. F-T-029-1545/1562 (a pair enqueued while its job is
// in flight re-runs exactly once), F-T-029-1543 (the pending set is bounded, the overflow is left to the sweep) and F-T-029-1563
// (the sweep pages forward through the pairs, so pairs that keep failing cannot starve the ones behind them).
import { describe, expect, it } from "vitest";

import { NOTICE_JOBS_AT_ONCE, NOTICE_PENDING_CAP, NOTICE_SWEEP_BATCH, NoticeQueue } from "./consent/notice.js";

const gate = () => {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { wait, open };
};

describe("NoticeQueue", () => {
  it("re-runs a pair enqueued while its job is in flight exactly once", async () => {
    const calls: string[] = [];
    const held = gate();
    const queue = new NoticeQueue({
      run: async (id) => { calls.push(id); if (calls.length === 1) await held.wait; },
      find: async () => [],
      onError: () => undefined,
    });
    queue.enqueue("x");
    expect(queue.state()).toEqual({ pending: 0, running: 1, dirty: 0 });
    for (let i = 0; i < 3; i++) queue.enqueue("x"); // mid-flight: one dirty flag, however many arrive
    expect(queue.state()).toEqual({ pending: 0, running: 1, dirty: 1 });
    held.open();
    await queue.drain();
    expect(calls).toEqual(["x", "x"]);
    expect(queue.state()).toEqual({ pending: 0, running: 0, dirty: 0 });
  });

  it("bounds the pending set under sustained distinct-pair arrivals and counts what it left to the sweep", async () => {
    const held = gate();
    const queue = new NoticeQueue({ run: () => held.wait, find: async () => [], onError: () => undefined });
    const overflow = 50;
    for (let i = 0; i < NOTICE_JOBS_AT_ONCE + NOTICE_PENDING_CAP + overflow; i++) queue.enqueue(`p${i}`);
    expect(queue.state()).toEqual({ pending: NOTICE_PENDING_CAP, running: NOTICE_JOBS_AT_ONCE, dirty: 0 });
    expect(queue.counters().dropped).toBe(overflow);
    queue.enqueue("p0"); // a pair that is running still coalesces at the cap: it is a dirty flag, not new pending work
    expect(queue.state()).toEqual({ pending: NOTICE_PENDING_CAP, running: NOTICE_JOBS_AT_ONCE, dirty: 1 });
    held.open();
    await queue.drain();
    expect(queue.state()).toEqual({ pending: 0, running: 0, dirty: 0 });
  });

  const ids = Array.from({ length: 2 * NOTICE_SWEEP_BATCH + 50 }, (_, index) => `f${String(index).padStart(5, "0")}`);
  const finder = (afters: string[]) => async (after: string) => {
    afters.push(after);
    return ids.filter((id) => id > after).slice(0, NOTICE_SWEEP_BATCH);
  };

  it("pages the sweep forward, wraps after the last page, and reaches pairs behind ones whose jobs keep failing", async () => {
    const afters: string[] = [];
    const seen = new Set<string>();
    let errors = 0;
    const queue = new NoticeQueue({
      run: async (id) => { seen.add(id); if (id < ids[NOTICE_SWEEP_BATCH]!) throw new Error("keeps failing"); },
      find: finder(afters),
      onError: () => { errors += 1; },
    });
    for (let page = 0; page < 4; page++) {
      await queue.sweep();
      await queue.drain();
    }
    expect(afters).toEqual(["", ids[NOTICE_SWEEP_BATCH - 1], ids[2 * NOTICE_SWEEP_BATCH - 1], ""]);
    expect(seen.size).toBe(ids.length); // the pairs behind the first (failing) page were swept
    expect(errors).toBe(2 * NOTICE_SWEEP_BATCH); // the failing first page ran on pages 1 and 4 only: 2 sweeps of that page
    expect(queue.counters().failures).toBe(errors);
  });

  it("does not move the sweep cursor past pairs it could not accept because the pending set is full", async () => {
    const held = gate();
    const afters: string[] = [];
    const queue = new NoticeQueue({ run: () => held.wait, find: finder(afters), onError: () => undefined });
    for (let i = 0; i < NOTICE_JOBS_AT_ONCE + NOTICE_PENDING_CAP; i++) queue.enqueue(`q${i}`);
    await queue.sweep();
    await queue.sweep();
    expect(afters).toEqual(["", ""]); // the rejected pairs are looked at again, not skipped
    held.open();
    await queue.drain();
  });
});
