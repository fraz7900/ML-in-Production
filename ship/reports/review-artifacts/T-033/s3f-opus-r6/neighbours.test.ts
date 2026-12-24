/** The neighbour cases of 861 to 865, on the whole mounted app. Those named N are suspicions and may be red. */
import { CALL_B } from "@app/test-support/callFakes";

import { BOX_SAM, KIM, listen, open, THANKS } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

beforeEach(() => {
  jest.useFakeTimers();
  listen();
});
afterEach(() => void jest.useRealTimers());

type World = Awaited<ReturnType<typeof open>>;
const DOUBT_SAM = "We don't know if Sam is blocked. Try again.";
const kinds = (w: World, from: number) => w.sent.slice(from).map((item) => item.kind).sort();
const grey = (w: World) => w.off(w.button("Try again"));

/** Sam's box: two reports and a Block, all failed; the tabs are in front. */
async function fullBox() {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Block");
  await w.answer(2, "lost");
  await w.press("Back");
  return w;
}

test("861 the other way round: the Block is refused, the report hangs: only the Block goes again, no report twice", async () => {
  const w = await fullBox();
  await w.press("Try again");
  expect(kinds(w, 3)).toEqual(["block", "report"]);
  const block = w.sent.findIndex((item, i) => i > 2 && item.kind === "block");
  await w.answer(block, "lost");
  expect(grey(w)).toBe(false);
  await w.press("Try again");
  expect(kinds(w, 5)).toEqual(["block"]);
  expect(grey(w)).toBe(true);
  await w.close();
});

test("861 the Block hangs, reports refused in turn: no second Block; after 30 s the Block can go again", async () => {
  const w = await fullBox();
  await w.press("Try again");
  const report = w.sent.findIndex((item, i) => i > 2 && item.kind === "report");
  await w.answer(report, "limited");
  for (let i = 0; i < 3; i += 1) {
    await w.press("Try again");
    await w.answer(w.sent.length - 1, "limited");
  }
  expect(kinds(w, 5)).toEqual(["report", "report", "report"]);
  await w.wait(30_000);
  await w.press("Try again");
  expect(kinds(w, 8)).toEqual(["block", "report"]);
  await w.close();
});

test("861 Close while the Block hangs: the older report can go, and the failed Block comes back, once", async () => {
  const w = await fullBox();
  await w.press("Try again");
  const report = w.sent.findIndex((item, i) => i > 2 && item.kind === "report");
  const block = w.sent.findIndex((item, i) => i > 2 && item.kind === "block");
  await w.press("Close"); // the Block and the newest report, both on their way
  await w.answer(report, "ok");
  expect(grey(w)).toBe(false);
  await w.press("Try again");
  expect(kinds(w, 5)).toEqual(["report"]);
  await w.answer(block, "lost");
  expect(w.see().join()).toContain(DOUBT_SAM);
  expect(grey(w)).toBe(false);
  await w.press("Try again");
  expect(kinds(w, 6)).toEqual(["block"]);
  await w.close();
});

test("861 a report of a screen is on its way: the box with reports only is grey, and free after 30 s", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  expect(grey(w)).toBe(true);
  await w.wait(30_000);
  expect(grey(w)).toBe(false);
  await w.close();
});

test("862 another reason and back to the sent one closes the form; a failure leaves it; the form then sends the new one", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.press("Hate");
  await w.press("Harassment");
  await w.answer(0, "ok");
  expect(w.send()).toBeUndefined();
  await w.submit("Harassment");
  await w.press("Hate");
  await w.answer(1, "lost");
  expect(w.send()).toBeDefined();
  await w.press("Send report");
  expect(w.sent[2]!.body.category).toBe("hate");
  expect(w.see()).toContain(BOX_SAM);
  await w.press("Someone under 18");
  await w.answer(2, "ok");
  expect(w.live()).toEqual(expect.arrayContaining([THANKS, BOX_SAM]));
  await w.press("Send report");
  expect(w.sent[3]!.body.category).toBe("minor_safety");
  await w.answer(3, "ok");
  expect(w.send()).toBeUndefined();
  await w.close();
});

test("862 on a profile and on a declined call", async () => {
  const w = await open();
  await w.profile();
  await w.submit("Harassment");
  await w.press("Hate");
  await w.answer(0, "ok");
  expect(w.send()).toBeDefined();
  await w.press("Back");
  await w.ring();
  await w.press("Decline");
  await w.submit("Harassment");
  await w.press("Hate");
  await w.answer(1, "ok");
  expect(w.send()).toBeDefined();
  await w.close();
});

test("N862 the same person rings again while the first call's report is on its way: what the form does", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.submit("Harassment");
  await w.ring({ id: CALL_B });
  const before = w.send() !== undefined;
  await w.answer(0, "ok");
  process.stdout.write(`\n[N862] form before the answer ${before}, after ${w.send() !== undefined} | live ${w.live().join()}\n`);
  await w.close();
});

test("864 closed in the box while the panel says it: also a call's line, and sent again and failed it is told again", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "ok");
  await w.submit("Harassment");
  await w.answer(2, "lost");
  await w.press("Close");
  await w.submit("Harassment");
  await w.answer(3, "lost");
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM); // a new failure after Close is told
  await w.close();
});

test("864 Close in the box while the same report is on its way from the panel: its failure is told", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "ok");
  await w.submit("Harassment");
  await w.press("Close");
  await w.press("Back");
  await w.answer(2, "lost");
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("864 Close of one report leaves another that the panel says", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost"); // the box: Harassment, the panel: Hate
  await w.press("Close");
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM);
  await w.press("Try again");
  expect(w.sent[2]!.body.category).toBe("hate");
  await w.close();
});

test("N864 a failed Block told in the panel and in the box: closed in the box, it does not come back after Back", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Block");
  await w.answer(0, "lost");
  await w.press("Back");
  expect(w.see()).toContain(DOUBT_SAM);
  await w.press("Sam");
  await w.press("Block");
  await w.answer(1, "lost"); // now the line and the box both say it
  await w.press("Close");
  expect(w.see()).not.toContain(DOUBT_SAM);
  await w.press("Back");
  expect(w.see()).not.toContain(DOUBT_SAM);
  await w.close();
});

test("865 three reports, refused or lost or given up after 30 s: each comes to the front in turn", async () => {
  const w = await open();
  await w.press("Sam");
  for (const [i, category] of ["Harassment", "Hate", "Someone under 18"].entries()) {
    await w.submit(category);
    await w.answer(i, "lost");
  }
  await w.press("Back");
  for (const how of ["limited", "lost", "30 s", "limited"] as const) {
    await w.press("Try again");
    if (how === "30 s") await w.wait(30_000);
    else await w.answer(w.sent.length - 1, how);
    expect(w.see()).toContain("and 2 more");
  }
  expect(w.sent.slice(3).map((item) => item.body.category)).toEqual(["minor_safety", "hate", "harassment", "minor_safety"]);
  await w.close();
});

test("865 Close while the retry is on its way, then refused: it comes back behind, and both can be reached", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Back");
  await w.press("Try again");
  await w.press("Close");
  expect(w.see()).not.toContain("and 1 more");
  await w.answer(2, "limited");
  expect(w.see()).toContain("and 1 more");
  await w.press("Try again");
  await w.answer(3, "ok");
  await w.press("Try again");
  expect(w.sent.slice(2).map((item) => item.body.category)).toEqual(["hate", "harassment", "hate"]);
  await w.close();
});

test("N865 two people: Kim's report is refused every time: Sam's can be sent without closing Kim's", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Someone under 18");
  await w.answer(0, "lost");
  await w.press("Back");
  await w.press("Kim");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Back");
  for (const i of [2, 3, 4]) {
    await w.press("Try again");
    await w.answer(i, "limited");
  }
  process.stdout.write(`\n[N865] ${w.sent.slice(2).map((item) => (item.body.targetAccountId === KIM ? "Kim" : "Sam")).join()} | ${w.live().join(" | ")}\n`);
  expect(w.sent.slice(2).map((item) => item.key)).toContain(w.sent[0]!.key);
  await w.close();
});
