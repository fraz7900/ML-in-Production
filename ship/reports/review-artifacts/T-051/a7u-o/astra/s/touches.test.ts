// Review only: the practice card's answers on the real Pressable, with React Native's order of events (A7m, 406/411).
import React from "react";
import { fakes, unfake, pass, turn } from "../a10/app";
import { mount } from "../a10/mount";
import { finger, readerClick } from "./finger";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/callFakes";
import { PracticeCard } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/ui/PracticeCard";
import { req } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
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


test("combined end with actual empty touches allows fresh tap",async()=>{
 const c=await card();c.f.down();c.f.second();c.get().onTouchEnd({nativeEvent:{touches:[]}});c.clock.advance(1100);await turn();
 c.f.down();c.f.up();await turn();expect(c.door.yes).toHaveBeenCalled();c.end()
})
