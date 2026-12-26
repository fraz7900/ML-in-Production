// Review only: the practice card's answers on the real Pressable, with React Native's order of events (A7m, 406/411).
import React from "react";
import { fakes, unfake, pass, turn } from "../a10/app";
import { mount } from "../a10/mount";
import { finger, readerClick } from "./finger";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { PracticeCard } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeCard";
import { req } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
beforeEach(() => fakes());
afterEach(() => unfake());

const YES = "Yes, start the call";
async function card() {
  const base = { name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
  let snapshot: any = { ...base, card: req({ requester: FRIEND, recipient: ME }) };
  const heard = new Set<() => void>();
  const door = { yes: jest.fn(), notNow: jest.fn(), microphone: async () => true, dismiss: jest.fn(), snapshot: () => snapshot, subscribe: (l: () => void) => { heard.add(l); return () => void heard.delete(l); } };
  const clock = new FakeClock();
  const s = mount(React.createElement(PracticeCard as any, { door, onReport: jest.fn(), setTimer: clock.setTimer }));
  await turn();
  const show = async (of: unknown) => { snapshot = { ...base, card: of }; heard.forEach((l) => l()); await turn(); };
  const get = (label = YES) => s.button(label)!.props;
  return { s, door, clock, show, get, f: finger(() => get()), g: finger(() => get("Not now")), end: () => s.render(null) };
}
const other = () => ({ ...req({ requester: FRIEND, recipient: ME }), id: "tlk_BBBBBBBBBBBBBBBBBBBBBB" });

test("control: a plain tap after the second says yes", async () => { const c = await card(); c.clock.advance(1100); c.f.down(); c.f.up(); await turn(); expect(c.door.yes).toHaveBeenCalledTimes(1); c.end(); });
test("off and back from inside the second: no", async () => {
  const c = await card(); c.f.down(); c.clock.advance(170); await pass(170); c.f.off(); c.clock.advance(1000); c.f.on(); c.f.up(); await turn();
  expect(c.door.yes).not.toHaveBeenCalled(); c.end();
});
test("the card goes away under the finger (its end reaches nothing); the NEXT card can be answered", async () => {
  const c = await card(); c.clock.advance(1100);
  c.f.down(); await c.show(null); // the button is gone, React Native tells its end to nobody
  await c.show(other()); c.clock.advance(1100);
  for (let n = 0; n < 5; n += 1) { c.f.down(); c.f.up(); await turn(); }
  const yes = c.door.yes.mock.calls.length;
  for (let n = 0; n < 5; n += 1) { c.g.down(); c.g.up(); await turn(); }
  console.log("after a card that went under the finger: yes", yes, "notNow", c.door.notNow.mock.calls.length);
  expect(yes).toBeGreaterThan(0); expect(c.door.notNow).toHaveBeenCalled(); c.end();
});
test("two fingers in the first second whose ends come as one event; later taps answer", async () => {
  const c = await card(); c.f.down(); c.f.second(); c.f.up(); c.clock.advance(1100); await turn();
  for (let n = 0; n < 5; n += 1) { c.f.down(); c.f.up(); await turn(); }
  const yes = c.door.yes.mock.calls.length;
  for (let n = 0; n < 5; n += 1) { c.g.down(); c.g.up(); await turn(); }
  console.log("after two fingers: yes", yes, "notNow", c.door.notNow.mock.calls.length);
  expect(yes).toBeGreaterThan(0); expect(c.door.notNow).toHaveBeenCalled(); c.end();
});
test("a tap refused in the first second, then a screen reader's activations", async () => {
  const c = await card(); c.f.down(); c.f.up(); await pass(250); c.clock.advance(1100); // React Native lets go after 130 ms
  for (let n = 0; n < 3; n += 1) { readerClick(c.get()); await turn(); }
  console.log("reader after a refused tap: yes", c.door.yes.mock.calls.length);
  expect(c.door.yes).toHaveBeenCalled(); c.end();
});
