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
 await t.front();await step(4000);
 console.log(t.asked,t.all.slice(-5),e.text(),t.owner.auth.currentAsked?.());
 expect(t.barred()).toBe(true);done();
});
test("draft belongs to the message after editing another and returning",async()=>{
 const {e,done}=await chat();
 for(const i of [0,1,0]){
 await e.tap("Report message",i);await step(650);
 console.log(i,e.field(WORDS)?.props.value);
 if(i===0&&e.field(WORDS)?.props.value!=="")expect(e.field(WORDS)?.props.value).toBe("words for m1");
 await e.type(WORDS,"words for m"+(i+1));await e.tap("Back");await step(650);
 }done()
});
test("success on chat-level report cannot clear matching words in another message form",async()=>{
 const {e,t,done}=await chat();t.w.wait.set(REPORTS,3000);
 await e.tap("Report");await step(650);await e.tap("Harassment");await e.type(WORDS,"important");await e.tap("Send report");
 await e.tap("Report message",1);await step(650);await e.type(WORDS,"important");await step(3100);
 expect(e.field(WORDS)?.props.value).toBe("important");done()
});
test.each(["chat","friends"])("silent failed background %s",async(where)=>{
 const {e,t,done}=await chat();
 if(where==="friends")await e.tap("Back");
 t.w.special.set(where==="friends"?FRIENDS:HISTORY,()=>no(500,"internal"));
 await t.front();await step(500);
 console.log(e.text());expect(e.text()).not.toMatch(/went wrong|try again/i);done()
});
test.each(["slow","failed"])("second visit while outgoing list %s",async(mode)=>{
 const {e,t,done}=await chat();await e.tap("Back");
 const owl="acct_FFFFFFFFFFFFFFFFFFFFFF",card={accountId:owl,handle:"quiet_owl",interests:["music"],languages:["en"]};
 const line="GET /v1/friend-requests",post="POST /v1/friend-requests";
 let standing=false;
 const req=makeRequest({from:ME,to:owl,status:"pending"});
 t.w.special.set("GET /v1/discovery",()=>jsonResponse({items:[card],nextCursor:null}));
 t.w.special.set("GET /v1/profiles/"+owl,()=>jsonResponse(card));
 t.w.special.set(line,()=>jsonResponse({items:standing?[req]:[]}));
 t.w.special.set(post,()=>{if(standing)return no(409,"conflict");standing=true;return jsonResponse(req)});
 await e.tap("Find friends");await e.tap("Music");await e.tap("Browse");await step(200);
 console.log(t.all.slice(-2));await e.tap(e.buttons().find(x=>x.includes("quiet_owl"))!);await step(200);
 await e.tap("Send friend request");await step(200);expect(e.text()).toContain("Friend request sent.");await e.tap("Back");
 if(mode==="slow")t.w.wait.set(line,4000);else t.w.special.set(line,()=>no(500,"internal"));
 await e.tap(e.buttons().find(x=>x.includes("quiet_owl"))!);await step(900);console.log(mode,e.text(),e.buttons());
 if(e.has("Send friend request"))await e.tap("Send friend request");await step(200);console.log(e.text());
 expect(t.count(post)).toBe(1);done()
})
