// PR #157 Opus review: sweep cursor under full refusal, partial refusal (short and full pages) and an empty page.
import { expect, it } from "vitest";
import { NoticeQueue, NOTICE_PENDING_CAP, NOTICE_SWEEP_BATCH } from "./consent/notice.js";

function harness(ids: string[]) {
  const cursors: string[] = [];
  const q = new NoticeQueue({
    find: async after => { cursors.push(after); return ids.filter(id => id > after).slice(0, NOTICE_SWEEP_BATCH); },
    run: async () => undefined,
    onError: () => undefined,
  });
  return { q, cursors };
}
const fill = (q: NoticeQueue, n: number, tag: string) => { for (let i = 0; i < n; i++) q.enqueue(`busy-${tag}-${i}`); };

it("full refusal keeps the cursor, and the next sweep with room resumes from it", async () => {
  const ids = Array.from({ length: 50 }, (_, i) => "f" + String(i).padStart(4, "0"));
  const { q, cursors } = harness(ids);
  q.pause();
  fill(q, NOTICE_PENDING_CAP, "a");
  await q.sweep(); await q.sweep();
  q.resume(); await q.drain();
  const seen = await q.sweep();
  expect(cursors).toEqual(["", "", ""]);
  expect(seen).toEqual(ids);
});

it("an empty page wraps to the start", async () => {
  const { q, cursors } = harness([]);
  await q.sweep(); await q.sweep();
  expect(cursors).toEqual(["", ""]);
});

it("no id is skipped and no wrap happens before every id was accepted once, with random room per sweep", async () => {
  const ids = Array.from({ length: 3 * NOTICE_SWEEP_BATCH + 37 }, (_, i) => "f" + String(i).padStart(5, "0"));
  const { q, cursors } = harness(ids);
  const accepted = new Set<string>();
  let seed = 7;
  for (let tick = 0; tick < 400 && accepted.size < ids.length; tick++) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    const room = (seed >> 8) % 60; // often smaller than the short tail page, sometimes 0
    q.pause();
    fill(q, NOTICE_PENDING_CAP - room, String(tick));
    const before = cursors.length;
    const found = await q.sweep();
    const cursor = cursors[before]!;
    if (cursor === "" && tick > 0) expect(accepted.size, `wrapped at tick ${tick}`).toBe(ids.length);
    found.slice(0, room).forEach(id => accepted.add(id));
    q.resume(); await q.drain();
  }
  expect(accepted.size).toBe(ids.length);
});
