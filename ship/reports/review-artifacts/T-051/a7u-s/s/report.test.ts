// Review only, A7k: the report form (577, 578, 579), in the whole app with the real React, in virtual time.
import { begin, end, step } from "../hij/phone2";
import { no, said } from "../hij/app";
import { M, REPORTS, WORDS, chat } from "./eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.5); said.length = 0; });
afterEach(end);
const THANKS = "Thanks, we received your report.";

test("577: a double tap on the form's Back stays in the chat and keeps the half-written message", async () => {
  const c = await chat(); await c.e.type("Message", "half a message"); await c.e.tap("Report message", 1); await step(2_000);
  c.e.hit("Back"); await step(60); if (c.e.has("Back")) c.e.hit("Back"); await step(100);
  expect(c.e.field("Message")?.props.value).toBe("half a message"); c.done();
});
test("578a: without words, a second tap on Send after the thanks sends nothing", async () => {
  const c = await chat(); await c.e.tap("Report message", 1); await step(600); await c.e.tap("Harassment");
  await c.e.tap("Send report"); await step(300); expect(c.e.text()).toContain(THANKS);
  if (c.e.has("Send report")) await c.e.tap("Send report"); await step(300);
  expect(c.reports()).toHaveLength(1); c.done();
});
test("578b: with words, a second tap on Send after the thanks sends nothing", async () => {
  const c = await chat(); await c.e.tap("Report message", 1); await step(600); await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude");
  await c.e.tap("Send report"); await step(300); expect(c.e.text()).toContain(THANKS);
  const can = c.e.has("Send report"); if (can) await c.e.tap("Send report"); await step(300);
  console.log("578b:", can, JSON.stringify(c.reports()));
  expect(c.reports()).toHaveLength(1); c.done();
});
test("578c: a success that comes late (after the failure was said) switches Send off too", async () => {
  const c = await chat(); await c.e.tap("Report message", 1); await step(600); await c.e.tap("Harassment"); c.t.w.wait.set(REPORTS, 40_000);
  await c.e.tap("Send report"); await step(60_000); console.log("578c:", c.e.text().slice(-160), c.e.has("Send report"));
  if (c.e.text().includes(THANKS) && c.e.has("Send report")) await c.e.tap("Send report"); await step(100);
  expect(c.reports()).toHaveLength(1); c.done();
});
test("579: m1's report is on its way, Back, m2's form: no thanks there, its words stay", async () => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 5_000); await c.e.tap("Report message", 0); await step(600);
  await c.e.type(WORDS, "words about m1"); await c.e.tap("Harassment"); await c.e.tap("Send report");
  await c.e.tap("Back"); await c.e.tap("Report message", 1); await step(6_000);
  console.log("579:", c.e.field(WORDS)!.props.value, "|", c.e.text().slice(-90), said);
  expect(c.e.text()).not.toContain(THANKS); expect(c.e.field(WORDS)!.props.value).toBe("words about m1"); c.done();
});
test.each(["Hate"])("862: another reason tapped while the report is out: the person is told that it arrived", async (reason) => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 2_000); await c.e.tap("Report message", 1); await step(600);
  await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await c.e.tap(reason); await step(3_000);
  console.log("862:", c.e.text().slice(-120), "| words now:", c.e.field(WORDS)!.props.value, "| Send on:", c.e.has("Send report"), "| said", said);
  expect(c.e.text()).toContain(THANKS); c.done();
});
test("862b: more words typed while the report is out: told, and the new words stay", async () => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 2_000); await c.e.tap("Report message", 1); await step(600);
  await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await c.e.type(WORDS, "they were rude, twice"); await step(3_000);
  expect(c.e.text()).toContain(THANKS); expect(c.e.field(WORDS)!.props.value).toBe("they were rude, twice"); expect(c.reports()).toHaveLength(1); c.done();
});
test("a report that is out while Block's question opens: its failure is told", async () => {
  const c = await chat(); c.t.w.wait.set(REPORTS, 2_000); c.t.w.special.set(REPORTS, () => no(500, "internal")); await c.e.tap("Report message", 1); await step(600);
  await c.e.tap("Harassment"); await c.e.type(WORDS, "they were rude"); await c.e.tap("Send report"); await c.e.tap("Block"); await step(3_000);
  const during = c.e.text(); await c.e.tap("Go back"); console.log("report fails under the question:", during.slice(-120), "||", c.e.text().slice(-120), said);
  expect(c.e.field(WORDS)!.props.value).toBe("they were rude"); expect(c.e.text()).not.toContain(THANKS); c.done();
});
test("a double tap on Send sends one; a refused early tap sends nothing and loses nothing", async () => {
  const c = await chat(); await c.e.tap("Report message", 1); await c.e.tap("Harassment"); await c.e.type(WORDS, "w");
  await c.e.tap("Send report"); await step(100); expect(c.reports()).toEqual([]); await step(600);
  c.e.hit("Send report"); c.e.hit("Send report"); await step(300); expect(c.reports()).toHaveLength(1); expect(c.reports()[0]).toMatchObject({ text: "w", messageId: M(2).id }); c.done();
});
