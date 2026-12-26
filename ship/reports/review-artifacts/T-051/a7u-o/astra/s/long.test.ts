import {begin,end,step,FRIENDS,STATUS,HISTORY} from "../hij/phone2";
import {no,jsonResponse, FRIEND} from "../hij/app";
import {chat,WORDS,REPORTS,M} from "./eyes";
import {makeRequest,ME} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(()=>{begin(); jest.spyOn(Math,"random").mockReturnValue(0.3)});
afterEach(end);
test("status sampled active before suspension must not override a later genuine refusal",async()=>{
 const {t,e,done}=await chat();
 t.w.events="down";t.w.wait.set(STATUS,2000);t.cut();await step(3100);
 expect(t.asked.at(-1)?.suspended).toBe(false);
 t.w.suspended=true;t.w.wait.set(FRIENDS,3000);t.w.wait.set(HISTORY,3000);
 await t.front();await step(6500);
 console.log(t.asked,t.all.slice(-5),e.text(),t.owner.auth.currentAsked?.());
 expect(t.barred()).toBe(true);done();
});
