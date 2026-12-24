/** Named orders of the brief, on the whole mounted app. */
import { act } from "react";

import { CALL_B } from "@app/test-support/callFakes";

import { BOX_SAM, KIM, listen, OFFLINE, open, spoken, THANKS } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

beforeEach(() => {
  jest.useFakeTimers();
  listen();
  spoken.length = 0;
});
afterEach(() => void jest.useRealTimers());

const DOUBT_SAM = "We don't know if Sam is blocked. Try again.";
const heard = () => spoken.map((item) => item.text);

test("failure, another reason, Back: the first is in the box, and Try again sends exactly it", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Someone under 18");
  expect(w.see()).toContain(BOX_SAM);
  await w.answer(1, "ok");
  expect(w.live()).toContain(THANKS);
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM);
  await w.press("Try again");
  expect(w.sent[2]!.key).toBe(w.sent[0]!.key);
  await w.answer(2, "ok");
  expect(w.see()).not.toContain(BOX_SAM);
  await w.close();
});

test("two failures and a retry; what the box says between them", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Back");
  expect(w.see()).toEqual(expect.arrayContaining([BOX_SAM, "and 1 more"]));
  await w.press("Try again");
  await w.answer(2, "ok");
  expect(w.sent[2]!.key).toBe(w.sent[1]!.key);
  expect(w.see()).toContain(BOX_SAM);
  expect(w.see()).not.toContain("and 1 more");
  await w.close();
});

test("the late answer of the first arrives while the second is on its way: the button stays grey, only the first goes", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.wait(30_000);
  await w.submit("Hate");
  expect(w.see()).toContain(BOX_SAM);
  await w.answer(0, "ok");
  expect(w.see()).not.toContain(BOX_SAM);
  expect(w.button("Sending…")).toBeDefined();
  expect(w.see()).not.toContain(THANKS);
  await w.answer(1, "lost");
  expect(w.see()).toContain(OFFLINE);
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("the same report twice: the first late answer never arrives, or arrives, or fails", async () => {
  for (const first of ["ok", "lost"] as const)
    for (const second of ["ok", "lost"] as const)
      for (const order of [[0, 1], [1, 0]]) {
        const w = await open();
        await w.press("Sam");
        await w.submit("Harassment");
        await w.wait(30_000);
        await w.submit("Harassment");
        for (const i of order) await w.answer(i, i === 0 ? first : second);
        const arrived = first === "ok" || second === "ok";
        const name = `${first} ${second} ${order.join()}`;
        await w.press("Back");
        expect([name, w.see().includes(BOX_SAM)]).toEqual([name, !arrived]);
        await w.close();
      }
});

test("two people: Sam's failure is not touched by Kim's report, and each is named", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit();
  await w.press("Back");
  await w.press("Kim");
  expect(await w.submit()).toBe(false); // Sam's is on its way
  await w.answer(0, "lost");
  expect(w.see()).toContain(BOX_SAM);
  expect(await w.press("Send report")).toBe(true);
  await w.answer(1, "ok");
  expect(w.live()).toEqual(expect.arrayContaining([THANKS, BOX_SAM]));
  await w.close();
});

test("a Block of the person whose report is on its way: both go, the chat closes, the failed report is in the box", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit();
  await w.press("Block");
  expect(w.sent.map((item) => item.kind)).toEqual(["report", "block"]);
  await w.answer(1, "ok");
  expect(w.button("Send")).toBeUndefined();
  await w.answer(0, "lost");
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("chat, call and box mixed: a report from the chat is on its way while Kim rings", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit();
  await w.ring({ caller: KIM });
  await w.press("Report");
  await w.press("Harassment");
  expect(w.off(w.button("Sending…"))).toBe(true);
  await w.answer(0, "lost");
  expect(heard()).toEqual([]); // 721
  await w.press("Send report");
  expect(w.sent[1]!.body).toMatchObject({ targetAccountId: KIM, context: "call" });
  expect(w.see()).toContain(BOX_SAM); // the chat's failure is told on the call's screen
  await w.answer(1, "ok");
  await w.press("Decline");
  await w.press("Close", 0);
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("841 on a declined call: failure, thanks, Close, in one batch or not: the box has the failure", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Someone under 18");
  await w.answer(1, "ok");
  await w.press("Close", 0);
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("a request that throws at once frees the button and is a failure", async () => {
  const w = await open();
  (w.scope.api as any).report = () => {
    throw new Error("broken");
  };
  await w.press("Sam");
  await w.submit();
  expect(w.button("Send report")).toBeDefined();
  expect(w.live()).not.toEqual([]);
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("what a screen reader is told: once each, and the button's state", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit();
  expect(w.button("Sending…").props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  await w.answer(0, "lost");
  expect(w.button("Send report").props.accessibilityState).toMatchObject({ disabled: false, busy: false });
  await w.press("Send report");
  await w.answer(1, "lost");
  await w.press("Send report");
  await w.answer(2, "ok");
  expect(heard()).toEqual([OFFLINE, OFFLINE, THANKS]);
  await w.close();
});

test("sign-out while a report is on its way: nothing said, nothing thrown", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit();
  await act(async () => void (await w.scope.drain()));
  await w.answer(0, "lost");
  expect(w.outbox.getSnapshot()).toEqual([]);
  await w.close();
});

// ---- Suspicions ----

test("F1 the box's Block on its way: a held report can be tried again", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.press("Block");
  await w.answer(1, "lost");
  await w.press("Back");
  expect(w.see().join()).toContain(DOUBT_SAM);
  await w.press("Try again"); // both go
  expect(w.sent.slice(2).map((item) => item.kind).sort()).toEqual(["block", "report"]);
  const report = w.sent.findIndex((item, i) => i > 1 && item.kind === "report");
  await w.answer(report, "limited"); // the report is refused at once, the Block hangs
  const states: string[] = [];
  for (let s = 0; s <= 30; s += 10) {
    states.push(`${s}s ${w.off(w.button("Try again")) ? "grey" : "free"} place ${w.outbox.getReportOnWay?.() ? "taken" : "free"}`);
    await w.wait(10_000);
  }
  process.stdout.write(`\n[F1] ${states.join(" | ")}\n`);
  expect(states[0]).toContain("0s free");
  await w.close();
});

test("F1b two held reports: after the first has arrived the next waits for the Block", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Block");
  await w.answer(2, "lost");
  await w.press("Back");
  await w.press("Try again");
  const report = w.sent.findIndex((item, i) => i > 2 && item.kind === "report");
  await w.answer(report, "ok");
  expect(w.off(w.button("Try again"))).toBe(false);
  await w.close();
});

test("F2 another reason picked while the first is on its way: the thanks does not close the form over it", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.press("Someone under 18");
  expect(await w.press("Sending…")).toBe(false);
  await w.answer(0, "ok");
  process.stdout.write(`\n[F2] sent ${w.sentKeys().join()} | live ${w.live().join()} | form ${w.send() !== undefined}\n`);
  expect(w.send()).toBeDefined();
  await w.close();
});

test("F2b another message picked while the first is on its way", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Report message", 0);
  await w.submit("Harassment");
  await w.press("Report message", 1);
  await w.answer(0, "ok");
  process.stdout.write(`\n[F2b] live ${w.live().join()} | form ${w.send() !== undefined}\n`);
  expect(w.send()).toBeDefined();
  await w.close();
});

test("F3 Close on the first of two equal texts: does anything a screen reader hears change?", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Back");
  const before = w.live();
  await w.press("Close");
  process.stdout.write(`\n[F3] ${JSON.stringify(before)} -> ${JSON.stringify(w.live())}\n`);
  await w.press("Close");
  expect(w.outbox.getSnapshot()).toEqual([]);
  await w.close();
});

test("F4 a report told in the panel and in the box: closed in the box, it does not come back after Back", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.answer(0, "lost");
  await w.submit("Hate"); // Harassment goes to the box
  await w.answer(1, "ok");
  await w.submit("Harassment");
  await w.answer(2, "lost"); // now the line and the box both say it
  expect(w.live()).toEqual(expect.arrayContaining([OFFLINE, BOX_SAM]));
  await w.press("Close");
  expect(w.see()).not.toContain(BOX_SAM);
  await w.press("Back");
  process.stdout.write(`\n[F4] after Back ${JSON.stringify(w.live())}\n`);
  expect(w.see()).not.toContain(BOX_SAM);
  await w.close();
});

test("F5 the newest report is refused every time: the older one can be sent without closing the newest", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Someone under 18");
  await w.answer(0, "lost");
  await w.submit("Hate");
  await w.answer(1, "lost");
  await w.press("Back");
  for (const i of [2, 3, 4]) {
    await w.press("Try again");
    await w.answer(i, "limited");
  }
  process.stdout.write(`\n[F5] ${w.sentKeys().join()}\n`);
  expect(w.sent.slice(2).map((item) => item.key)).toContain(w.sent[0]!.key);
  await w.close();
});

test("the same person rings again while the report about the first call is on its way", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.submit();
  await w.ring({ id: CALL_B });
  await w.answer(0, "lost");
  await w.press("Decline");
  process.stdout.write(`\n[ring again] ${w.see().join(" | ")}\n`);
  await w.press("Close", 0);
  process.stdout.write(`\n[ring again, closed] ${w.see().join(" | ")}\n`);
  await w.close();
});
