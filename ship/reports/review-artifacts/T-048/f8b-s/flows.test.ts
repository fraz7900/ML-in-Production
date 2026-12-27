import {begin,end,phoneApp,LIST,request,FRIEND,ME,press,jsonResponse,REPORT,field,deferred} from "./o/phone";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
afterEach(end);
const error=()=>jsonResponse({error:"internal"},500);
for(const kind of ["Report","Block"])test("failure of "+kind+" stays across acceptance",async()=>{
 begin("ios");const q=await phoneApp();const {app}=q;
 try{
 await q.browse();await q.visit();
 const endpoint=kind==="Report"?REPORT:"POST /v1/blocks";
 q.answers.set(endpoint,error);
 await press(app,kind);
 if(kind==="Report"){await press(app,"Harassment");await press(app,"Send report")}else await press(app,"Block");
 expect(q.sent).toContain(endpoint);
 const failure=kind==="Report"?"Something went wrong. Please try again.":"We don't know if this person is blocked. Please try again.";
 expect(app.text()).toContain(failure);
 q.data(LIST,{items:[request(ME,FRIEND,"accepted")]});await q.online();
 expect(app.text()).toContain("already connected");
 expect(app.text()).toContain(failure);
 }finally{app.unmount()}
});
for(const via of ["Try again","Send report"])test("retype after first 204 then second fails via "+via,async()=>{
 begin("android");const q=await phoneApp();const {app}=q;
 try{
 await q.chat();
 const box=safetyOutboxFor(q.owner.scopes.current()!)!;
 const posts:ReturnType<typeof deferred<Response>>[]=[];
 q.answers.set(REPORT,()=>{const r=deferred<Response>();posts.push(r);return r.promise});
 const words="sent once";
 await press(app,"Report message");field(app).onChangeText!(words);await app.pass();
 await press(app,"Harassment");await press(app,"Send report");
 await app.pass(31000);
 if(via==="Try again")await press(app,"Back");
 await press(app,via);expect(posts).toHaveLength(2);
 posts[0].resolve(new Response(null,{status:204}));await app.pass(700);
 expect(box.draft(FRIEND)).toBe("");
 if(via==="Send report")await press(app,"Back");
 await press(app,"Report message");field(app).onChangeText!(words);await app.pass();
 expect(field(app).value).toBe(words);
 posts[1].resolve(error());await app.pass(700);
 expect([field(app).value,box.draft(FRIEND)]).toEqual([words,words]);
 }finally{app.unmount()}
});
