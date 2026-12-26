// Review only: what returns cost (A7h and A7i), and how soon a missed message is there. The whole app, the real React.
import { begin, end, phone2, dice, MIN, STATUS, HISTORY, FRIENDS } from "./phone2";
import { makeMessage } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { FRIEND } from "./app";
beforeEach(begin);
afterEach(end);
const rows: string[] = [];
afterAll(() => console.log(rows.join("\n")));
const tally = (t: Awaited<ReturnType<typeof phone2>>, from: number) => {
  const by = new Map<string, number>(); t.all.slice(from).forEach(({ line }) => by.set(line.replace(/frnd_\w+/, "F"), (by.get(line.replace(/frnd_\w+/, "F")) ?? 0) + 1));
  return `${t.all.length - from} requests ${JSON.stringify([...by])}`;
};

test("ten returns in ten seconds, and an hour of looking in, on several networks", async () => {
  for (const [name, set, every, times] of [
    ["ten returns in ten seconds, all good", () => undefined, 1_000, 10],
    ["ten returns in ten seconds, no network", (w: any) => { w.net = "down"; }, 1_000, 10],
    ["ten returns in ten seconds, events refused", (w: any) => { w.events = "refused"; }, 1_000, 10],
    ["an hour, a look every 10 s, all good", () => undefined, 10_000, 360],
    ["an hour, a look every 10 s, events refused", (w: any) => { w.events = "refused"; }, 10_000, 360],
    ["an hour, a look every 10 s, cut after 11 s", (w: any) => { w.lives = () => 11_000; }, 10_000, 360],
    ["an hour, a look every 13 s, cut after 11 s", (w: any) => { w.lives = () => 11_000; }, 13_000, 277],
  ] as [string, (w: any) => void, number, number][]) {
    jest.spyOn(Math, "random").mockImplementation(dice(name.length * 77));
    const t = await phone2(dice(3)); await t.run(12_000); await t.press("calm_fox");
    set(t.w); if (name !== "all good") t.cut(); await t.run(name.includes("all good") ? 12_000 : 2 * MIN);
    const [from, tries, asked] = [t.all.length, t.tries.length, t.asked.length];
    for (let n = 0; n < times; n += 1) { await t.front(); await t.run(every); }
    const gaps = t.asked.slice(asked + 1).map((one, n) => one.at - t.asked[asked + n]!.at);
    rows.push(`${name}: ${t.tries.length - tries} connections, ${t.asked.length - asked} status questions (least gap ${gaps.length ? Math.min(...gaps) / 1000 : "-"} s); ${tally(t, from)}`);
    t.s.render(null);
  }
}, 300_000);

test("the connection is found dead at each return, every 20 s for an hour: the 60 s between two questions", async () => {
  for (const order of ["closed, then the return", "the return, then closed"]) {
    jest.spyOn(Math, "random").mockImplementation(dice(order.length * 7));
    const t = await phone2(dice(3)); await t.run(12_000);
    const asked = t.asked.length;
    for (let n = 0; n < 180; n += 1) {
      if (order.startsWith("closed")) { t.cut(); await t.front(); } else { await t.front(); t.cut(); }
      await t.run(20_000);
    }
    const mine = t.asked.slice(asked); const gaps = mine.slice(1).map((one, n) => one.at - mine[n]!.at);
    rows.push(`${order}: ${mine.length} status questions in an hour, least gap ${Math.min(...gaps) / 1000} s`);
    t.s.render(null);
  }
}, 300_000);

test("a missed message after a return: ms until it is seen", async () => {
  for (const [name, slow, act] of [
    ["good network, connection open", 50, () => undefined],
    ["good network, connection found dead", 50, (t: any) => t.cut()],
    ["slow network (3 s an answer), connection found dead", 3_000, (t: any) => t.cut()],
    ["events refused, REST good", 50, (t: any) => { t.w.events = "refused"; t.cut(); }],
  ] as [string, number, (t: any) => void][]) {
    const waits: number[] = [];
    for (let seed = 1; seed <= 10; seed += 1) {
      jest.spyOn(Math, "random").mockImplementation(dice(seed * 41));
      const t = await phone2(dice(seed)); await t.run(12_000); await t.press("calm_fox"); await t.run(1_000);
      t.w.slow = () => slow; t.date(60 * MIN);
      t.w.messages = [...t.w.messages, makeMessage("new", "2026-12-24T00:01:00.000Z", FRIEND)];
      act(t); await t.front();
      let ms = 0; while (!t.s.text().includes("hello new") && ms < 60_000) { await t.run(50, undefined, 50); ms += 50; }
      waits.push(ms); t.s.render(null);
    }
    rows.push(`missed message, ${name}: ${Math.min(...waits)} to ${Math.max(...waits)} ms`);
    expect(Math.max(...waits)).toBeLessThanOrEqual(slow + 100);
  }
  void STATUS; void HISTORY; void FRIENDS;
}, 300_000);
