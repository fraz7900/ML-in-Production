// Review only, A7k2 (565): in the whole app, a request sent while suspended is refused late, after the lift is known.
import { begin, end, phone2, dice, step, FRIENDS } from "../hij/phone2";
beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); });
afterEach(end);
test.each([3_000, 6_000, 9_000])("the refusal arrives %i ms after it was asked for; the lift was known before", async (late) => {
  const t = await phone2(dice(5)); await t.run(12_000); await t.press("calm_fox"); await t.run(1_000);
  // The server suspends; a return reads the friends (slow) and the chat (fast): the fast 403 bars at once.
  t.w.suspended = true; t.w.wait.set(FRIENDS, late); t.cut(); await t.front(); await step(100);
  const first = t.barred();
  t.w.suspended = false; // lifted at once
  t.w.wait.delete(FRIENDS);
  let known = -1; const log: string[] = [];
  for (let ms = 0; ms < late + 3_000; ms += 100) { await t.run(100, undefined, 100); if (ms === 300) await t.front(); if (known < 0 && !t.barred()) { known = ms; log.push(`lift known after ${ms} ms`); } else if (known >= 0 && t.barred() && !log.at(-1)!.startsWith("barred")) log.push(`barred again at ${ms} ms`); else if (known >= 0 && !t.barred() && log.at(-1)!.startsWith("barred")) log.push(`free again at ${ms} ms`); }
  await t.run(120_000); log.push(`two minutes later barred ${t.barred()}`);
  console.log(`late ${late}: barred at first ${first};`, log.join("; "));
  expect(log.join()).not.toContain("barred again"); t.s.render(null);
});
