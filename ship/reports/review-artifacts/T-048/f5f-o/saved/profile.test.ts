import {begin,end,ears,phoneApp,press,REPORT,THANKS,deferred,field,action,jsonResponse} from "./o/phone";
afterEach(()=>end());
for(const cover of [true,false])for(const change of ["words","reason","none"])test("profile cover "+cover+" edit "+change,async()=>{
 begin("ios");const e=ears(),n=e.times(THANKS);const q=await phoneApp();
 try{
  await q.browse();await q.visit();const post=deferred<Response>();q.answers.set(REPORT,()=>post.promise);
  await press(q.app,"Report");field(q.app).onChangeText!("first");await q.app.pass();
  await press(q.app,"Harassment");await press(q.app,"Send report");await q.app.pass(31000);
  if(change==="words"){field(q.app).onChangeText!("second");await q.app.pass()}
  if(change==="reason")await press(q.app,"Hate");
  if(cover){q.answers.set("GET /v1/friendships",()=>jsonResponse({error:"client_too_old"},403));await q.owner.api.listFriends().catch(()=>{});await q.app.pass()}
  post.resolve(new Response(null,{status:204}));await q.app.pass();
  if(cover)await press(q.app,"Not now");
  const open=!!action(q.app,"Send report");
  console.log("profile",cover,change,open,e.times(THANKS)-n);
  expect(open).toBe(change!=="none");
  if(change==="words")expect(field(q.app).value).toBe("second");
  if(open)await press(q.app,"Report");
  expect(e.times(THANKS)-n).toBe(1);
  if(change==="none"){
   await press(q.app,"Report");expect(action(q.app,"Send report")?.props.accessibilityState.disabled).toBe(true);
  }
 }finally{q.app.unmount()}
})
