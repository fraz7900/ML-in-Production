import {app,fakes,unfake,press,turn,deferred,jsonResponse,FRIEND,no} from "./app";
import {makeRequest} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
beforeEach(()=>fakes());
afterEach(()=>unfake());
test.each([true,false])("empty resync beats pre-removal inbox snapshot, old answer last = %s",async(last)=>{
 const a=await app(),s=await a.start();
 const path="GET /v1/friend-requests";
 const held=deferred<Response>();
 a.answers.set(path,()=>held.promise);
 a.good("GET /v1/friendships",{items:[]});
 try{
 await press(s,"Requests");expect(a.count(path)).toBe(1);
 const resolve=async()=>{held.resolve(jsonResponse({items:[makeRequest()]}));await turn()};
 if(!last){await resolve();expect(s.button("Accept")).toBeDefined()}
 a.good(path,{items:[]});a.answers.set("GET /v1/profiles/"+FRIEND,()=>no(404,"not_found"));
 await a.online();expect(a.count(path)).toBe(2);
 expect(s.button("Accept")).toBeUndefined();
 if(last)await resolve();
 expect(s.errors).toEqual([]);
 expect(s.text()).toContain("No requests waiting.");
 }finally{s.render(null)}
});
