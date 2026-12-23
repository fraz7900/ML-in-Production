/** Single questions of the brief in the whole app with real React. */
import { AccessibilityInfo } from "react-native";

import { all, BLOCK_DOUBT, BOX_BLOCK, BOX_REPORT, OFFLINE, textOf, THANKS, world, type App } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
beforeEach(() => announce.mockClear());
const said = () => announce.mock.calls.map(([text]) => text);
const CALL_A = "call_DDDDDDDDDDDDDDDDDDDDDD";

async function onProfile(app: App) {
  await app.press("Find friends");
  await app.press("chess");
  await app.press("Browse");
  await app.press("Samen · chess");
}

describe.each(["chat", "profile"])("561 on the %s", (place) => {
  const start = async () => {
    const w = world();
    const app = await w.open();
    await (place === "chat" ? app.press("Sam") : onProfile(app));
    return { w, app };
  };
  test.each([[true, "block first"], [false, "report first"]])("answers between two drawings (%s, %s): both lines", async (blockFirst) => {
    const { w, app } = await start();
    await app.press("Block");
    await app.report("Hate");
    const { act } = jest.requireActual("react") as typeof import("react");
    await act(async () => {
      if (blockFirst) { w.answerNow(0, false); w.answerNow(1, true); }
      else { w.answerNow(1, true); w.answerNow(0, false); }
    });
    expect(app.live().slice(0, 2)).toEqual([BLOCK_DOUBT, THANKS]);
    expect([...said()].sort()).toEqual([THANKS, BLOCK_DOUBT].sort());
  });
  test("a report that works after a failed block leaves it; a second block that works closes the screen", async () => {
    const { w, app } = await start();
    await app.press("Block");
    await w.answer(0, false);
    await app.report("Hate");
    await w.answer(1, true);
    expect(app.live().slice(0, 2)).toEqual([BLOCK_DOUBT, THANKS]);
    await app.press("Block");
    await w.answer(2, true);
    expect(app.buttons("Block")).toHaveLength(0);
    expect(app.see()).not.toContain(BOX_BLOCK);
  });
});

test("701: the first send works late, then the second, equal one is refused: does the person who stayed hear anything?", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment");
  await w.answer(0, false); // as after 30 seconds without an answer
  expect(app.see()).toContain(OFFLINE);
  await app.press("Send report");
  await w.late(0); // the first one had arrived after all
  await w.answer(1, false);
  process.stdout.write(`701 a: lines ${JSON.stringify(app.live())}, form open ${app.buttons("Send report").length > 0}, announced ${JSON.stringify(said())}\n`);
  expect(app.see()).toContain(THANKS);
});

test("701 b: sent, gone back, opened again, sent again; the first works, the second is refused", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment");
  await app.press("Back");
  await app.press("Sam");
  await app.report("Harassment");
  await w.answer(0, true);
  await w.answer(1, false);
  process.stdout.write(`701 b: lines ${JSON.stringify(app.live())}, form open ${app.buttons("Send report").length > 0}\n`);
  expect(app.see()).toContain(THANKS);
});

test("again: a second failed block and a second failed report: what is drawn and announced", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.press("Block");
  await w.answer(0, false);
  await app.press("Block");
  const during = app.live().slice(0, 2);
  await w.answer(1, false);
  process.stdout.write(`again: during ${JSON.stringify(during)}, after ${JSON.stringify(app.live().slice(0, 2))}, announced ${JSON.stringify(said())}\n`);
  expect(said()).toEqual([BLOCK_DOUBT, BLOCK_DOUBT]);
});

test("two reports: a success about another message takes the place of a failure while the person stays", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.press("Report message", 0);
  await app.report("Hate");
  await w.answer(0, false);
  await app.press("Report message", 1);
  await app.report("Hate");
  await w.answer(1, true);
  const stayed = app.see().filter((line) => line === THANKS || line === OFFLINE);
  await app.press("Back");
  process.stdout.write(`two reports: while there ${JSON.stringify(stayed)}, after Back ${JSON.stringify(app.see().filter((line) => line === BOX_REPORT))}\n`);
  expect(app.see()).toContain(BOX_REPORT);
});

test("call: a failed block and a late report", async () => {
  const w = world();
  const app = await w.open();
  await w.ring(CALL_A);
  await app.report("Hate");
  await app.press("Block");
  await w.answer(1, false);
  process.stdout.write(`call, block failed: ${JSON.stringify(app.see())}\n   live ${JSON.stringify(app.live())} announced ${JSON.stringify(said())}\n`);
  expect(app.see()).toContain(BLOCK_DOUBT);
  await w.answer(0, true);
  process.stdout.write(`call, report worked: ${JSON.stringify(app.see())}\n   announced ${JSON.stringify(said())}\n`);
  expect(app.see()).toContain(BLOCK_DOUBT);
  await app.press("Block");
  await w.answer(2, false);
  process.stdout.write(`call, block failed again: ${JSON.stringify(app.see())}\n   announced ${JSON.stringify(said())}\n`);
  expect(app.see()).toContain(BLOCK_DOUBT);
});

test("look: Text nodes on the chat and the profile before anything is sent, empty ones too", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  process.stdout.write(`look chat: ${JSON.stringify(app.texts().map(textOf))}\n`);
  await app.press("Back");
  await onProfile(app);
  process.stdout.write(`look profile: ${JSON.stringify(app.texts().map(textOf))}\n`);
  expect(all({ type: "x", props: {}, children: [] })).toHaveLength(1);
});

test("own failure only: a success of another report leaves the failure this line is about", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment");
  await w.answer(0, false);
  await app.report("Hate");
  await w.answer(1, false);
  await w.late(0); // the first arrived after all; the second did not
  expect(app.see()).toContain(OFFLINE);
});
