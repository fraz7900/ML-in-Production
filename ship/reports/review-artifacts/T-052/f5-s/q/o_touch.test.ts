// Review O: the touch rule (517, 454, 457) with `touches` as React Native sends it (all fingers still on the screen).
import { createPracticeCard } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/practiceCard";
import { readFileSync } from "node:fs";
import React from "react";
import { fakes, unfake, turn } from "../a10/app";
import { mount } from "../a10/mount";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { PracticeCard } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeCard";
import { req } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
beforeEach(() => fakes());
afterEach(() => unfake());
void createPracticeCard; void readFileSync;

const RECT = { measure: (done: (...at: number[]) => void) => done(0, 0, 100, 100, 10, 10) };
const ev = (left: number) => ({ persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined, currentTarget: RECT, nativeEvent: { pageX: 40, pageY: 50, touches: Array.from({ length: left }, () => ({})) } });
const YES = "Yes, start the call";
async function card() {
  const base = { name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
  const snapshot: any = { ...base, card: req({ requester: FRIEND, recipient: ME }) };
  const door = { yes: jest.fn(), notNow: jest.fn(), microphone: async () => true, dismiss: jest.fn(), snapshot: () => snapshot, subscribe: () => () => undefined };
  const clock = new FakeClock();
  const s = mount(React.createElement(PracticeCard as any, { door, onReport: jest.fn(), setTimer: clock.setTimer }));
  await turn();
  const p = () => s.button(YES)!.props;
  const down = (n = 1) => { p().onStartShouldSetResponder?.(); p().onResponderGrant(ev(n)); p().onTouchStart?.(ev(n)); };
  const up = (left = 0) => { p().onResponderRelease(ev(left)); p().onTouchEnd?.(ev(left)); };
  return { s, door, clock, p, down, up, second: (n = 2) => p().onTouchStart?.(ev(n)), secondUp: (left = 0) => p().onTouchEnd?.(ev(left)), end: () => s.render(null) };
}
test("two fingers in the first second, one end event for both (touches empty): the next tap answers", async () => {
  const c = await card(); c.down(); c.second(); c.up(0); c.clock.advance(1100); await turn();
  expect(c.door.yes).not.toHaveBeenCalled();
  c.down(); c.up(); await turn(); expect(c.door.yes).toHaveBeenCalledTimes(1); c.end();
});
test("517: first finger in the first second, second finger after it, any order of lifting: no", async () => {
  for (const firstUp of [true, false]) {
    const c = await card(); c.down(); c.clock.advance(1100); c.second();
    if (firstUp) { c.secondUp(1); c.up(0); } else { c.up(1); c.secondUp(0); }
    await turn(); expect(c.door.yes).not.toHaveBeenCalled();
    c.down(); c.up(); await turn(); expect(c.door.yes).toHaveBeenCalledTimes(1); c.end();
  }
});
test("a thumb resting elsewhere: the card is not dead for good", async () => {
  const c = await card(); c.down(2); c.up(1); c.clock.advance(1100); await turn();
  let taps = 0;
  while (c.door.yes.mock.calls.length === 0 && taps < 6) { taps += 1; c.down(2); c.up(1); await turn(); }
  console.log("thumb stays elsewhere: taps needed", taps, "yes", c.door.yes.mock.calls.length);
  let free = 0;
  while (c.door.yes.mock.calls.length === 0 && free < 6) { free += 1; c.down(1); c.up(0); await turn(); }
  console.log("thumb lifted: further taps needed", free);
  expect(c.door.yes).toHaveBeenCalled(); c.end();
});
