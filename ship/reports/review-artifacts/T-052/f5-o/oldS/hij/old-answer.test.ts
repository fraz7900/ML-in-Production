// Review only: F-T-048-492 again. The A7d brief: "An answer that was asked for before the connection opened is thrown away".
// The server takes a connection only from a person who is not suspended, so an opening is newer proof than an older answer.
import { begin, end, phone, dice, MIN } from "./phone";

beforeEach(begin);
afterEach(end);

test.each([
  ["closed by the suspension, asked, lifted, open again, then the older answer", 3_000],
  ["the same with an answer that is still under way when the connection has stood", 9_800],
])("%s", async (_name, answerAfter) => {
  const t = await phone(dice(5));
  jest.spyOn(Math, "random").mockReturnValue(0);
  await t.run(15_000);
  expect([t.online(), t.barred()]).toEqual([true, false]);
  // The server suspends the person and closes the connection; the app asks, and the answer is slow.
  t.w.slow = () => answerAfter;
  const before = t.asked.length;
  t.w.suspended = true;
  await t.run(500);
  expect(t.asked.slice(before)).toMatchObject([{ suspended: true, done: null }]);
  // Lifted half a second later: the app's next connection is taken.
  t.w.suspended = false; t.w.slow = () => 50;
  const at = t.openings.length;
  await t.run(2_000);
  expect([t.openings.length, t.online(), t.barred()]).toEqual([at + 1, true, false]);
  expect(t.asked.at(-1)!.done).toBe(null);
  await t.run(10_000);
  const wrongly = t.barred();
  const words = t.s.text().slice(0, 120);
  await t.run(60 * MIN);
  console.log(`answer after ${answerAfter} ms: shown as suspended ${wrongly}; an hour later, untouched, ${t.barred()}\n${words}`);
  expect(wrongly).toBe(false);
}, 60_000);
