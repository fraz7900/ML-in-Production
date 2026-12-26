// Review only, T-048 A7i (F-T-048-537): the wait for the next connection is measured with the date alone (eventSocket.ts,
// timerDueAt and lastAttemptAt). What happens at a return when the date was set back, and when the phone slept with the
// timers standing still (Android: JavaTimerManager uses nanoTime, which does not count deep sleep)?
import { begin, end, phone, dice, MIN } from "./phone";
beforeEach(begin);
afterEach(end);

/** The network was away for five minutes with the app in front, so the next try is up to 30 s off. */
const away = async (seed: number) => {
  jest.spyOn(Math, "random").mockImplementation(dice(seed * 311));
  const t = await phone(dice(seed));
  await t.run(12_000);
  t.w.net = "down";
  await t.run(5 * MIN);
  // Just after a failed try: the longest wait is ahead.
  const n = t.tries.length;
  while (t.tries.length === n) await t.run(500);
  t.w.net = "up";
  return t;
};
const untilOnline = async (t: Awaited<ReturnType<typeof phone>>, most: number) => {
  let ms = 0;
  while (!t.online() && ms < most) { await t.run(500); ms += 500; }
  return ms / 1000;
};
const rows: string[] = [];
afterAll(() => console.log(rows.join("\n")));

test.each([
  ["no return, the clock is right", 0, false],
  ["a return, the clock is right", 0, true],
  ["a return, the clock was set back by a minute", -MIN, true],
  ["a return, the clock was set back by an hour", -60 * MIN, true],
  ["no return, the clock was set back by an hour", -60 * MIN, false],
  ["a return, the clock was set forward by an hour (or: the phone slept an hour, its timers standing still)", 60 * MIN, true],
] as [string, number, boolean][])("%s", async (name, shift, returns) => {
  const waits: number[] = [];
  for (let seed = 1; seed <= 8; seed += 1) {
    const t = await away(seed);
    if (shift !== 0) jest.setSystemTime(Date.now() + shift);
    if (returns) await t.front();
    waits.push(await untilOnline(t, 70 * MIN));
    t.s.render(null);
  }
  rows.push(`${name}: live events after ${waits.join(", ")} s`);
  expect(Math.max(...waits)).toBeLessThanOrEqual(returns ? 6.5 : 31);
}, 200_000);

test("clock set back by an hour while the first wait of a lost connection runs: the return makes it an hour", async () => {
  jest.spyOn(Math, "random").mockImplementation(dice(77));
  const t = await phone(dice(3));
  await t.run(12_000);
  t.w.net = "down"; await t.run(40_000);
  jest.setSystemTime(Date.now() - 60 * MIN);
  await t.front(); await t.run(5_000); await t.front();
  t.w.net = "up";
  const s = await untilOnline(t, 70 * MIN);
  rows.push(`two returns after the clock was set back: live events after ${s} s`);
  expect(s).toBeLessThanOrEqual(31);
}, 200_000);
