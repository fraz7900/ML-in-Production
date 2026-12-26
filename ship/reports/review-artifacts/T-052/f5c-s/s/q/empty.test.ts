// Review O: a new sign-in while the old one's question is out (662); Close at the real card (579); a refresh skipped with a dropped page (497, 416).
import React from "react";
import { app, fakes, unfake, press, turn, deferred, jsonResponse } from "../a10/app";
import { mount } from "../a10/mount";
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/session/sessionStore";
import { ScopeOwner } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/sync/sessionScope";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/events/bus";
import { SafetyOutbox } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { SafetyPanel } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { PracticeReport } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { memoryStorage, sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";
import { FakeClock } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: ({ children }: any) => children }));
beforeEach(() => fakes("android"));
afterEach(() => unfake());
const flush = async () => { for (let k = 0; k < 6; k += 1) await new Promise((r) => setImmediate(r)); };
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
type Held = ReturnType<typeof deferred<Response>>;


import {ProfileScreen} from "../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
const input = (s: any) => s.hosts().find((h: any) => typeof h.props.onChangeText === "function")!.props as any;

test.each(["chat","profile"])("empty practice Close after another %s form typed the same words",async context=>{
 const outbox = new SafetyOutbox({block:jest.fn(),report:jest.fn()},new EventBus());const api={block:jest.fn(),report:jest.fn()};
 const card=mount(React.createElement(PracticeReport,{reporting:{api,outbox,blockPeer:async()=>"ok",open:null,set:jest.fn()},reported:{requestId:"r1",accountId:FRIEND,name:"calm_fox"},covered:()=>false}));
 await turn();card.tap("Report");await turn();input(card).onChangeText("same");await turn();expect(input(card).value).toBe("same");
 input(card).onChangeText("");await turn();expect(input(card).value).toBe("");
 card.tap("Report");await turn();expect(card.hosts().some(h=>typeof h.props.onChangeText==="function")).toBe(false);
 const other=mount(React.createElement(SafetyPanel,{api,outbox,openOnly:true,onBlocked:jest.fn(),target:{accountId:FRIEND,context,...(context==="chat"?{messageId:"m1"}:{})}}));
 try {
 await turn();input(other).onChangeText("same");await turn();expect(input(other).value).toBe("same");
 card.tap("Close");await turn();console.log("other draft and fallback",context,[input(other).value,outbox.draft(FRIEND)]);
 expect([input(other).value,outbox.draft(FRIEND)]).toEqual(["same","same"]);
 }finally{other.render(null);card.render(null)}
});
