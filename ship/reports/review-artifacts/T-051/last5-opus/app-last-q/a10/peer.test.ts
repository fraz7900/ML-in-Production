import {app,fakes,unfake,press,turn,deferred,jsonResponse,FRIEND,no,said} from "./app";
import {FRIENDSHIP,makeMessage} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(()=>fakes());
afterEach(()=>unfake());
test("a failed report hands a gone name to the safety hint",async()=>{
 const a=await app();
 const path="GET /v1/friendships/"+FRIENDSHIP+"/messages";
 a.good(path,{items:[makeMessage("abc","2026-12-24T00:00:00.000Z",FRIEND)]});
 const s=await a.start();
 try{
 await press(s,"calm_fox");await press(s,"Report");await press(s,"Harassment");
 const held=deferred<Response>();a.answers.set("POST /v1/reports",()=>held.promise);
 await press(s,"Send report");expect(a.count("POST /v1/reports")).toBe(1);
 a.good("GET /v1/friendships",{items:[]});a.answers.set(path,()=>no(404,"not_found"));
 await a.online();expect(s.text()).not.toContain("calm_fox");expect(s.text()).not.toContain("hello abc");
 expect(s.text()).toContain("still send your report");
 await press(s,"Back");said.length=0;
 held.resolve(no(503,"internal"));await turn();
 expect(s.text()).toContain("Try again");
 console.log(s.text(),said);
 expect(s.text()).not.toContain("calm_fox");
 }finally{s.render(null)}
});
test("a late chat send should not restore cleared message history under the kept report",async()=>{
 const a=await app(),path="/v1/friendships/"+FRIENDSHIP+"/messages";
 const msg=makeMessage("abc","2026-12-24T00:00:00.000Z",FRIEND);
 a.good("GET "+path,{items:[msg]});
 const s=await a.start();
 const {LoaderStore}=require("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/src/hooks/loaderStore");
 const reload=jest.spyOn(LoaderStore.prototype,"configure");
 try{
 await press(s,"calm_fox");
 const history=reload.mock.contexts.find(store=>store.getSnapshot().data?.[0]?.text==="hello abc");
 expect(history).toBeDefined();
 const held=deferred<Response>();a.answers.set("POST "+path,()=>held.promise);
 s.field("Message").props.onChangeText("hello def");await turn();await press(s,"Send");expect(a.count("POST "+path)).toBe(1);
 await press(s,"Report");a.good("GET /v1/friendships",{items:[]});a.answers.set("GET "+path,()=>no(404,"not_found"));
 await a.online();expect(s.text()).toContain("still send your report");
 expect(history.getSnapshot().data).toEqual([]);
 held.resolve(jsonResponse(makeMessage("def","2026-12-24T00:00:01.000Z"),201));await turn();
 expect(s.text()).not.toContain("hello def");
 expect(history.getSnapshot().data).toEqual([]);
 }finally{s.render(null)}
});
