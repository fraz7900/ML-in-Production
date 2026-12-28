// F-T-029-1581 (PR #155 round 2, Astra): the sweep retries a refused tail before wrapping to the start.
import { expect, it } from "vitest";
import { NoticeQueue, NOTICE_JOBS_AT_ONCE, NOTICE_PENDING_CAP, NOTICE_SWEEP_BATCH } from "./consent/notice.js";

it("1581 retries a refused tail before wrapping when each sweep has room for half a page", async () => {
  const room = NOTICE_SWEEP_BATCH / 2;
  const ids = Array.from({ length: NOTICE_SWEEP_BATCH + 1 }, (_, i) => "f" + String(i).padStart(4, "0"));
  const tail = ids.at(-1)!;
  const cursors: string[] = [];
  let hold: Promise<void>;
  let reached = false;
  const q = new NoticeQueue({
    find: async after => {
      cursors.push(after);
      return ids.filter(id => id > after).slice(0, NOTICE_SWEEP_BATCH);
    },
    run: async id => {
      if (id.startsWith("busy")) return hold;
      if (id === tail) reached = true;
      else throw new Error("persistent failure");
    },
    onError: () => undefined,
  });
  for (let tick = 0; tick < 6 && !reached; tick++) {
    let release!: () => void;
    hold = new Promise<void>(resolve => { release = resolve; });
    for (let i = 0; i < NOTICE_JOBS_AT_ONCE + NOTICE_PENDING_CAP - room; i++) q.enqueue("busy" + i);
    await q.sweep();
    release();
    await q.drain();
  }
  expect(reached, JSON.stringify({ cursors, counters: q.counters() })).toBe(true);
});
