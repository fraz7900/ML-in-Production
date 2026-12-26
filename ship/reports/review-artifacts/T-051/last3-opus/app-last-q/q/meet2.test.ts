// Review only (258e6b2f): guards of the report form, Back, Block and the late answers, one after the other; and a real suspension after a lift.
import { begin, end, phone2, dice, step, FRIENDS, HISTORY, STATUS } from "../hij/phone2";
import { no, said } from "../hij/app";
import { finger } from "./finger";
import { M, REPORTS, BLOCKS, WORDS, chat } from "./eyes";
beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); said.length = 0; });
afterEach(end);
const THANKS = "Thanks, we received your report.";
type Chat = Awaited<ReturnType<typeof chat>>;
const host = (c: Chat, label: string) => { const one = c.t.s.button(label); if (one === undefined) throw new Error("no " + label); return one.props as Record<string, any>; };

test("R1: the report is out, Back to the chat, it succeeds: the person hears the thanks somewhere", async () => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 3_000); await c.e.tap("Report message", 1); await step(600);
  await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await step(600); await c.e.tap("Back"); await step(4_000);
  console.log("R1:", c.e.text().slice(-260), "| said", said, "| reports", c.reports().length);
  await c.e.tap("Report message", 1); await step(700); console.log("R1 again:", c.e.text().slice(-200), "words:", c.e.field(WORDS)!.props.value);
  expect(c.reports()).toHaveLength(1); c.done();
});
test("R2: the same, it fails: the person is told", async () => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 3_000); c.t.w.special.set(REPORTS, () => no(500, "internal")); await c.e.tap("Report message", 1); await step(600);
  await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await step(600); await c.e.tap("Back"); await step(4_000);
  console.log("R2:", c.e.text().slice(-300), "| said", said); expect(c.e.text()).toMatch(/report/i); expect(c.e.text()).toMatch(/not have been sent|went wrong|not sent/i); c.done();
});
test("R3: Block, Go back, Block, Block at human speed (700 ms): one block, nothing swallowed", async () => {
  const c = await chat(); await c.e.tap("Block"); await step(700); await c.e.tap("Go back"); await step(700); await c.e.tap("Block"); await step(700); await c.e.tap("Block"); await step(700);
  console.log("R3:", c.blocks().length, c.e.text().slice(0, 200)); expect(c.blocks()).toHaveLength(1); c.done();
});
test("R4: a finger rests on Block while the question opens (second finger), then real taps: at most one is lost", async () => {
  const c = await chat(); const f = finger(() => host(c, "Block")); f.down(); f.second(); f.up(); await step(50);
  await step(700); let taps = 0;
  while (c.blocks().length === 0 && taps < 6) { const g = finger(() => host(c, "Block")); g.down(); g.up(); taps += 1; await step(700); }
  console.log("R4 taps needed:", taps); expect(taps).toBeLessThanOrEqual(2); c.done();
});
test("R5: Block fails, asked again: the question comes, the second time it works; both told", async () => {
  const c = await chat(); c.t.w.special.set(BLOCKS, () => no(500, "internal")); await c.e.tap("Block"); await step(700); await c.e.tap("Block"); await step(700);
  console.log("R5 failed:", c.e.text().slice(-260)); const first = c.e.text(); c.t.w.special.set(BLOCKS, () => new Response(null, { status: 204 }));
  await c.e.tap("Block"); await step(700); if (c.blocks().length < 2) await c.e.tap("Block"); await step(700);
  console.log("R5 after:", c.blocks().length, c.e.text().slice(0, 200)); expect(first).toMatch(/block/i); expect(c.blocks()).toHaveLength(2); c.done();
});
test("R6: the same reason about the same message once more, later: is the switched-off button explained?", async () => {
  const c = await chat(); await c.e.tap("Report message", 1); await step(600); await c.e.tap("Harassment"); await c.e.tap("Send report"); await step(700);
  console.log("R6 thanks:", c.e.text().slice(-200), "Send on:", c.e.has("Send report")); expect(c.e.text()).toContain(THANKS); c.done();
});
test("S5: a status question is out when the suspension comes; its answer 'active' arrives before the 403: when is the bar known?", async () => {
  const t = await phone2(dice(5)); await t.run(12_000); await t.press("calm_fox"); await t.run(130_000);
  t.w.wait.set(HISTORY, 4_000); t.w.wait.set(FRIENDS, 4_000); t.w.wait.set(STATUS, 1_000);
  const n = t.asked.length; t.cut(); let at = -1; let asked = 0;
  for (let ms = 0; ms < 12_000 && t.asked.length === n; ms += 100) { await t.run(100, undefined, 100); asked = ms; } // status goes out
  await t.front(); t.w.suspended = true; // reads go out just before / with the suspension
  t.w.wait.delete(HISTORY); t.w.wait.delete(FRIENDS);
  for (let ms = 0; ms < 400_000; ms += 100) { await t.run(100, undefined, 100); if (t.barred()) { at = ms; break; } }
  console.log("S5: status asked after", asked, "barred after", at, "status answers", JSON.stringify(t.asked.slice(n).map(({ at: a, suspended, done }) => [Math.round(a), suspended, done])));
  expect(at).toBeGreaterThanOrEqual(0); expect(at).toBeLessThan(75_000); t.s.render(null);
});
test("S5b: a request asked while suspended, its 403 slower than an 'active' status of just before: ignored; what brings the bar?", async () => {
  const t = await phone2(dice(5)); await t.run(12_000); await t.press("calm_fox"); await t.run(130_000);
  const token = (t.owner.auth as any).token(); const mark = t.owner.auth.currentAsked();
  t.w.wait.set(STATUS, 1_500); const check = t.owner.auth.checkAccount(); await step(100);
  t.w.suspended = true; await step(1_600); await check; const after = t.owner.auth.currentAsked();
  t.owner.auth.suspended(token, mark); // the 403 of a request sent before the answer, refused for a suspension that is real
  const ignored = !t.barred(); let at = -1;
  for (let ms = 0; ms < 400_000; ms += 100) { await t.run(100, undefined, 100); if (t.barred()) { at = ms; break; } }
  console.log("S5b: mark", mark, "->", after, "ignored", ignored, "barred after", at, "ms"); expect(at).toBeGreaterThanOrEqual(0); t.s.render(null);
});
