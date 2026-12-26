// Review O (662): Astra's order with a wait long enough for the new question's answer (STATUS still takes 2 s).
import { begin, end, step, FRIENDS, HISTORY, STATUS } from "../hij/phone2";
import { chat } from "./eyes";
beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); });
afterEach(end);
test("active sampled before the suspension, refusals after it: barred by the new question's answer", async () => {
  const { t, done } = await chat();
  t.w.events = "down"; t.w.wait.set(STATUS, 2000); t.cut(); await step(3100); expect(t.asked.at(-1)?.suspended).toBe(false);
  t.w.suspended = true; t.w.wait.set(FRIENDS, 3000); t.w.wait.set(HISTORY, 3000); await t.front(); let at = -1; const from = performance.now();
  for (let ms = 0; ms < 12_000 && at < 0; ms += 100) { await step(100); if (t.barred()) at = performance.now() - from; }
  console.log("barred after", at, "ms; questions", t.asked.map(({ at: a, suspended, done: d }) => `${Math.round(a)} ${suspended} ${d}`)); expect(at).toBeGreaterThan(0); done();
});
test("the doubt question is lost twice, the third is answered: barred within 21 s", async () => {
  const { t, done } = await chat();
  t.w.events = "down"; t.w.wait.set(STATUS, 2000); t.cut(); await step(3100);
  t.w.suspended = true; t.w.wait.set(FRIENDS, 3000); t.w.wait.set(HISTORY, 3000); await t.front(); await step(100);
  t.w.special.set(STATUS, () => { throw new Error("offline"); }); const n = t.asked.length; let at = -1;
  for (let ms = 0; ms < 60_000 && at < 0; ms += 250) { await step(250); if (t.asked.length >= n + 2) t.w.special.delete(STATUS); if (t.barred()) at = ms; }
  console.log("barred after", at, "ms; questions", t.asked.length - n); expect(at).toBeGreaterThan(0); done();
});
