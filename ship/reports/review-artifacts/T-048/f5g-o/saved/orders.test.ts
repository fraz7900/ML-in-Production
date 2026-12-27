import { begin, deferred, ears, end, field, jsonResponse, live, phoneApp, press, REPORT, THANKS, action, type Phone } from "./o/phone";
afterEach(()=>end());
const ok=()=>new Response(null,{status:204});
async function send(q:Phone, words:string){
 const post=deferred<Response>();q.answers.set(REPORT,()=>post.promise);
 await press(q.app,"Report message",0);
 if(words){field(q.app).onChangeText!(words);await q.app.pass()}
 await press(q.app,"Harassment");await press(q.app,"Send report");
 return post;
}
for(const os of ["ios","android"] as const) for(const words of ["","message"]) for(const how of ["500","timeout","204"]){
 test("retry "+os+" "+how+" "+words, async()=>{
  begin(os);const e=ears(),start=e.times(THANKS); const q=await phoneApp();
  try{
   await q.chat();const first=await send(q,words);await press(q.app,"Back");await q.app.pass(31000);
   const retry=deferred<Response>();q.answers.set(REPORT,()=>retry.promise);await press(q.app,"Try again");
   expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2);
   const read=()=>[e.times(THANKS)-start,live(q.app).filter(w=>w===THANKS).length];
   first.resolve(ok());await q.app.pass();const once=read();
   if(how==="timeout")await q.app.pass(31000);else retry.resolve(how==="204"?ok():jsonResponse({error:"internal"},500));
   await q.app.pass();const twice=read();console.log("retry",os,words,how,once,twice);
   if(os==="ios")expect([once[0],twice[0]]).toEqual([1,how==="204"?2:1]);
  }finally{q.app.unmount()}
 })
}
for(const covered of [false,true]) test("changed words "+covered,async()=>{
 begin("ios");const e=ears(),start=e.times(THANKS);const q=await phoneApp();
 try{
  await q.chat();const first=await send(q,"sent");await q.app.pass(31000);
  field(q.app).onChangeText!("changed");await q.app.pass();
  if(covered){q.answers.set("GET /v1/friendships",()=>jsonResponse({error:"client_too_old"},403));await q.owner.api.listFriends().catch(()=>{});await q.app.pass()}
  first.resolve(ok());await q.app.pass();if(covered)await press(q.app,"Not now");
  expect(field(q.app).value).toBe("changed");
  console.log("changed",covered,e.times(THANKS)-start,action(q.app,"Send report")?.props.accessibilityState,q.app.text());
  await press(q.app,"Send report");expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2)
 }finally{q.app.unmount()}
})
