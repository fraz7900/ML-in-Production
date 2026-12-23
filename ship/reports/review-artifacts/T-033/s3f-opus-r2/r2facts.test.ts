/** Round 2, single questions in the whole app with real React. */
import { AccessibilityInfo } from "react-native";

import { BOX_REPORT, OFFLINE, textOf, THANKS, world } from "./world";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);

test("741 two reports fail, the older failure last; the older one turns out to have arrived: is the other failure still said?", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment");
  await app.report("Hate");
  await w.answer(1, false); // Hate failed and never arrives
  await w.answer(0, false); // Harassment failed too: the line is about it now, with the same words
  await w.late(0); // Harassment had arrived
  const there = app.live();
  await app.press("Back");
  process.stdout.write(`741: while there ${JSON.stringify(there)}, box after Back: ${String(app.see().includes(BOX_REPORT))}\n`);
  expect(there).toContain(OFFLINE);
});

test("742 a report said to have failed turns out to have arrived, nothing sent again: any word?", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment");
  await w.answer(0, false);
  await w.late(0);
  process.stdout.write(`742: lines ${JSON.stringify(app.live())}, form open ${String(app.buttons("Send report").length > 0)}\n`);
  expect(app.see()).toContain(THANKS);
});

test("744 the latest send of a screen that is gone is refused after an equal one arrived: a newer failure in the box stays", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  await app.report("Harassment"); // 0: the only, so the latest, send of the first screen
  await app.press("Back");
  await app.press("Sam");
  await app.report("Harassment");
  await w.answer(1, true);
  await app.report("Harassment");
  await w.answer(2, false); // sent again, and this one failed
  await app.press("Back");
  expect(app.see()).toContain(BOX_REPORT);
  await w.answer(0, false);
  expect(app.see()).toContain(BOX_REPORT);
});

// The `accessible` value is set inside React Native's own Text, which the test preset replaces: this only prints.
test("743 iOS: the empty lines are elements for VoiceOver", async () => {
  const w = world();
  const app = await w.open();
  await app.press("Sam");
  const empty = app.texts().filter((n) => n.props.accessibilityLiveRegion === "polite" && textOf(n) === "");
  process.stdout.write(`743: ${JSON.stringify(empty.map((n) => ({ accessible: n.props.accessible, style: n.props.style })))}\n`);
  expect(empty.filter((n) => n.props.accessible === true)).toEqual([]);
});
