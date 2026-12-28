// Question 2: createMinute alone, with lists that behave as the SQL does (after the mark first, then from the start; 500).
// @ts-nocheck
import { createMinute } from "@erase/queue.js";

const LIMIT = 500;
type Item = { id: string; ended: string; kind: "good" | "throws" | "waits" | "forever" | "batches"; left: number; ms: number };
const key = (m: { ended: string; id: string }) => `${m.ended}|${m.id}`;

function world(kinds: Item[][], options: { everyKind?: boolean; budgetMs?: number; listError?: (k: number, minute: number) => boolean;
  drain0?: boolean; clock?: { now: number; stands?: boolean } } = {}) {
  const clock = options.clock ?? { now: 0 };
  const steps: string[] = [];
  let failed = 0, minuteNo = 0;
  const visited = kinds.map(() => new Set<string>());
  const pass = (ms: number) => { if (!clock.stands) clock.now += ms; };
  const queues = kinds.map((items, k) => ({
    drain: options.drain0 !== false && k === 0,
    list: async (after) => {
      pass(5);
      if (options.listError?.(k, minuteNo)) throw new Error("list");
      const open = items.filter((i) => i.left > 0).sort((a, b) => key(a) < key(b) ? -1 : 1);
      const rank = (i: Item) => after && key(i) > key(after) ? 0 : 1;
      return open.sort((a, b) => rank(a) - rank(b)).slice(0, LIMIT).map(({ id, ended }) => ({ id, ended }));
    },
    step: async (id) => {
      const item = items.find((i) => i.id === id)!;
      pass(item.ms); steps.push(`${k}:${id}`); visited[k].add(id);
      if (item.kind === "throws") throw new Error("x");
      if (item.kind === "waits") return "idle";
      if (item.kind === "forever") return "more";
      item.left--;
      return item.kind === "batches" ? "more" : "did";
    },
  }));
  const budgetMs = options.budgetMs ?? 10_000;
  const run = createMinute(queues, { now: () => clock.now, pause: async () => { pass(20); }, stopped: () => false,
    failed: () => { failed++; }, turnMs: budgetMs / queues.length, everyKind: options.everyKind ?? true });
  return { steps, visited, clock, get failed() { return failed; },
    minute: async () => { const from = clock.now; await run(clock.now + budgetMs); minuteNo++; const took = clock.now - from; clock.now += 60_000; return took; } };
}
const many = (n: number, kind: Item["kind"], ms = 10, tag = "a", ended = "2026", left = 1): Item[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${tag}${String(i).padStart(5, "0")}`, ended, kind, left, ms }));

for (const kind of ["throws", "waits", "forever"] as const) {
  it(`1200 that are "${kind}" with one same time in front of a good one: the good one goes, in every kind`, async () => {
    for (let k = 0; k < 7; k++) {
      if (k === 0 && kind === "forever") continue; // chats drain: checked apart
      for (const ms of [10, 260, 1100]) {
        const kinds = Array.from({ length: 7 }, () => [] as Item[]);
        const good = { id: "z", ended: "2026", kind: "good", left: 1, ms: 10 } as Item;
        kinds[k] = [...many(1200, kind, ms), good];
        const w = world(kinds);
        let minutes = 0;
        while (good.left && minutes < 1500) { await w.minute(); minutes++; }
        console.log(kind, "queue", k, "step ms", ms, "good one gone after minutes:", minutes);
        expect(good.left).toBe(0);
      }
    }
  });
}

it("all kinds full of slow work: each kind gets on every minute, all is done, and the minute ends", async () => {
  const kinds = Array.from({ length: 7 }, (_, k) => many(60, k === 0 ? "batches" : k % 2 ? "good" : "batches", k === 3 ? 2900 : 1000, "a", "2026", k % 2 ? 1 : 3));
  const w = world(kinds);
  let minutes = 0, longest = 0;
  while (kinds.some((items) => items.some((i) => i.left > 0)) && minutes < 5000) {
    const before = w.steps.length;
    longest = Math.max(longest, await w.minute()); minutes++;
    const did = new Set(w.steps.slice(before).map((s) => s[0]));
    kinds.forEach((items, k) => { if (items.some((i) => i.left > 0)) expect(did.has(String(k)), `kind ${k} minute ${minutes}`).toBe(true); });
  }
  console.log("slow full: minutes", minutes, "longest minute ms", longest);
  expect(minutes).toBeLessThan(5000);
});

it("a list error of one kind, always or now and then, keeps no other kind out", async () => {
  for (let bad = 0; bad < 7; bad++) {
    const kinds = Array.from({ length: 7 }, () => many(50, "good"));
    const w = world(kinds, { listError: (k, m) => k === bad && m < 5 });
    for (let m = 0; m < 5; m++) await w.minute();
    kinds.forEach((items, k) => expect(items.filter((i) => i.left > 0).length, `bad ${bad} kind ${k}`).toBe(k === bad ? 50 : 0));
    expect(w.failed).toBe(5);
    await w.minute();
    expect(kinds[bad].filter((i) => i.left > 0)).toHaveLength(0);
  }
});

it("a chat that always says more keeps the other chats out (the same in the old loop), but no other kind", async () => {
  const kinds = Array.from({ length: 7 }, () => many(3, "good"));
  kinds[0] = [...many(1, "forever"), ...many(3, "good", 10, "b")];
  const w = world(kinds);
  for (let m = 0; m < 20; m++) await w.minute();
  console.log("endless chat: chats visited", [...w.visited[0]]);
  for (let k = 1; k < 7; k++) expect(kinds[k].every((i) => i.left === 0)).toBe(true);
});

it("a clock that stands: ends when nothing says more for ever; one that jumps ahead: each kind gets its one step", async () => {
  const standing = world(Array.from({ length: 7 }, () => many(500, "waits")), { clock: { now: 5, stands: true } });
  await standing.minute();
  expect(standing.steps).toHaveLength(3500);
  const late = world(Array.from({ length: 7 }, () => many(5, "good", 100_000)));
  await late.minute();
  expect(late.steps.map((s) => s[0])).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
  // Back: the step sets the clock back by an hour. How long does the minute run on?
  const clock = { now: 10_000_000 };
  const kinds = Array.from({ length: 7 }, () => many(2000, "good", 10));
  const back = world(kinds, { clock });
  const list = kinds[1][0]; list.ms = -3_600_000;
  await back.minute();
  console.log("clock back by an hour: steps in that minute", back.steps.length, "(at most 7 lists of 500)");
  expect(back.steps.length).toBeLessThanOrEqual(3500);
});

it("random worlds: every item that can go goes, every item is visited within a bound, every minute ends", async () => {
  let s = 7; const dice = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let worst = 0, longest = 0;
  for (let round = 0; round < 400; round++) {
    const kinds = Array.from({ length: 7 }, (_, k) => Array.from({ length: Math.floor(dice() * 40) }, (_, i) => {
      const kind = (["good", "throws", "waits", "forever", "batches"] as const)[Math.floor(dice() * 5)];
      return { id: `i${String(i).padStart(3, "0")}`, ended: `${2020 + Math.floor(dice() * 3)}`, left: 1 + Math.floor(dice() * 4),
        ms: 1 + dice() * (dice() < 0.1 ? 2900 : 60), kind: k === 0 && kind === "forever" ? "throws" : kind } as Item;
    }));
    const w = world(kinds, { budgetMs: [0, 500, 10_000][Math.floor(dice() * 3)] });
    const canGo = () => kinds.some((items) => items.some((i) => i.left > 0 && (i.kind === "good" || i.kind === "batches")));
    let minutes = 0;
    while (canGo() && minutes < 1000) { longest = Math.max(longest, await w.minute()); minutes++; }
    worst = Math.max(worst, minutes);
    expect(minutes, `round ${round}`).toBeLessThan(1000);
    kinds.forEach((items, k) => items.forEach((i) => { if (i.kind === "good" || i.kind === "batches") expect(w.visited[k].has(i.id)).toBe(true); }));
  }
  console.log("random worlds 400: most minutes", worst, "longest minute ms", Math.round(longest));
});
