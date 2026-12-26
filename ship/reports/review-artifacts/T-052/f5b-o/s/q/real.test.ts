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
test.each([["profile","card r1"],["call","call c1"]])("Panel wiring %s",async(context,place)=>{
 const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
 const scope=context+"\0";const message="chat\0m1";
 outbox.setDraftFor(FRIEND,message,"first");
 const form=()=>mount(React.createElement(SafetyPanel,{api:{},outbox,openOnly:true,onBlocked:jest.fn(),place,target:{accountId:FRIEND,context}}));
 const s=form();await turn();expect(input(s).value).toBe("first");
 input(s).onChangeText("words");await turn();s.render(null);await turn();
 outbox.setDraftFor(FRIEND,"chat\0m2","other");outbox.giveUpDraft(FRIEND,place);
 expect(outbox.draftFor(FRIEND,scope)).toBe("");expect(outbox.draft(FRIEND)).toBe("other");expect(outbox.draftFor(FRIEND,message)).toBe("first");
 const s2=form();await turn();expect(input(s2).value).toBe("");s2.render(null);outbox.giveUpDraft(FRIEND,place);
 expect(outbox.draft(FRIEND)).toBe("other");outbox.close();expect(outbox.draft(FRIEND)).toBe("");expect(outbox.draftFor(FRIEND,message)).toBe("");
})
test.each(["together","after render"])("two offers %s",async delay=>{
 const card={accountId:FRIEND,handle:"calm_fox",interests:["music"],languages:["en"]};
 const api={getProfile:async()=>card,listFriendRequests:async()=>({items:[]}),sendFriendRequest:jest.fn(()=>new Promise(()=>{}))};
 const render=()=>mount(React.createElement(ProfileScreen,{api,profile:card,own:card,onBack:jest.fn()}));
 const a=render(),b=render();
 try{
 await turn();a.tap("Send friend request");if(delay==="after render")await turn();
 if(b.button("Send friend request"))b.tap("Send friend request");await turn();
 console.log(delay,a.text(),b.text());expect(api.sendFriendRequest).toHaveBeenCalledTimes(1)
 }finally{a.render(null);b.render(null)}
})
