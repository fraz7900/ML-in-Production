// Review O (579, 661): words and thanks in the whole app; then Close at the card and at the ended call on the real outbox.
import { AccessibilityInfo, Platform } from "react-native";
import { begin, end, step, FRIENDS } from "../hij/phone2";
import { FRIEND, jsonResponse, no } from "../hij/app";
import { FRIENDSHIP } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { SafetyOutbox, cardPlace, callPlace } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/bus";
import { chat, WORDS, REPORTS } from "./eyes";

beforeEach(() => { begin(); jest.spyOn(Math, "random").mockReturnValue(0.3); });
afterEach(() => { end(); });
const THANKS = "Thanks, we received your report.";
const OTHER = "acct_" + "Q".repeat(22);
type C = Awaited<ReturnType<typeof chat>>;
const count = (c: C) => c.e.texts().filter((one) => one === THANKS).length;
const open = async (c: C, i: number) => { await c.e.tap("Report message", i); await step(650); };
const back = async (c: C) => { await step(650); await c.e.tap("Back"); await step(650); };
const value = (c: C) => c.e.field(WORDS)?.props.value;
const send = async (c: C, ms = 3000) => { c.t.w.wait.set(REPORTS, ms); await c.e.tap("Harassment"); await c.e.tap("Send report"); };
const two = async () => {
  const c = await chat();
  c.t.w.special.set(FRIENDS, () => jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }, { id: "fshp_" + "Q".repeat(22), friend: OTHER, friendHandle: "slow_hare", since: "2026-12-02T10:00:00.000Z" }] }));
  await c.t.front(); await step(7000); return c;
};


test("a single success while another form is open, close, reopen and close",async()=>{
 const c=await chat();try{
 await open(c,0);await c.e.type(WORDS,"a");await send(c,3000);await back(c);await open(c,1);await step(4000);
 const counts=[count(c)]; await back(c);counts.push(count(c));await open(c,2);counts.push(count(c));await back(c);counts.push(count(c));
 console.log(counts,c.reports().length);expect(counts).toEqual([0,1,0,0])
 }finally{c.done()}
})
