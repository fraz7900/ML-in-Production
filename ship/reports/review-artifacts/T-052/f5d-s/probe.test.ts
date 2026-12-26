import {begin,end,phoneApp,deferred,ears,REPORT,THANKS,press,action,live,field,jsonResponse,FRIEND} from "./o/phone";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
afterEach(end);
const ok=()=>new Response(null,{status:204});
const fail=()=>jsonResponse({error:"internal"},500);
const friends="GET /v1/friendships";
for(const [mode,words] of [["barred",""],["barred","words"],["waiting","words"],["other",""],["covered","words"],["gone",""],["signedOut","words"],["lateRetry",""]] as const)
for(const os of ["ios","android"] as const) test(os+" "+mode+" "+words,async()=>{
 begin(os);
 const e=ears(),n=e.times(THANKS),q=await phoneApp(),app=q.app;
 const count=()=>os==="ios"?e.times(THANKS)-n:live(app).filter(line=>line===THANKS).length;
 const scope=q.owner.scopes.current()!,box=safetyOutboxFor(scope)!;
 const events:boolean[]=[];
 box.onSent((r,u)=>{if(r.kind==="report")events.push(u)});
 try{
  await q.chat();
  const a=deferred<Response>(),b=deferred<Response>();
  q.answers.set(REPORT,()=>a.promise);
  await press(app,"Report message",0);
  if(words){field(app).onChangeText!(words);await app.pass()}
  await press(app,"Harassment");await press(app,"Send report");await press(app,"Back");
  await app.pass(31000);q.answers.set(REPORT,()=>b.promise);await press(app,"Try again");
  expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2);
  if(mode==="other"||mode==="waiting")await press(app,"Report message",1);
  if(mode==="covered"){
    const was=q.answers.get(friends)!;
    q.answers.set(friends,()=>jsonResponse({error:"client_too_old"},403));
    await q.owner.api.listFriends().catch(()=>{});await app.pass();q.answers.set(friends,was);
    expect(action(app,"Not now")).toBeDefined();
  }
  if(mode==="barred")await q.suspend();
  if(mode==="gone"){await press(app,"Back");await press(app,"Find friends")}
  a.resolve(ok());await app.pass();expect(events).toEqual([true]);
  const first=count();
  if(mode==="waiting"){expect(first).toBe(0);await q.suspend()}
  if(mode==="barred"||mode==="waiting"){
    expect(count()).toBe(0);await q.lift();expect(q.owner.scopes.current()).toBe(scope);
    expect(safetyOutboxFor(scope)).toBe(box);
  }
  if(mode==="signedOut"){
    await q.owner.auth.signOut();await app.pass();
    await q.owner.auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true} as never);await app.pass();
    expect(q.owner.scopes.current()).not.toBe(scope);
  }
  const before=count();
  if(mode==="lateRetry"){await app.pass(31000);b.resolve(ok())}else b.resolve(fail());
  await app.pass();
  if(mode==="other")await press(app,"Back");
  if(mode==="covered")await press(app,"Not now");
  console.log(os,mode,words,{first,before,after:count(),events,drawn:app.text().includes(THANKS)});
  if(mode==="signedOut"){expect(app.text()).not.toContain(THANKS);expect(events).toEqual([true]);return}
  expect(box.getSnapshot()).toHaveLength(0);expect(box.getReportOnWay()).toBe(false);
  expect(count()).toBe(mode==="lateRetry"&&os==="ios"?2:1);
 }finally{app.unmount()}
});
test("Block retry via notice, block.applied then failed retry",async()=>{
 begin("android");const q=await phoneApp(),app=q.app,scope=q.owner.scopes.current()!;
 const box=safetyOutboxFor(scope)!,events:boolean[]=[];
 box.onSent((r,u)=>{if(r.kind==="block")events.push(u)});
 try{
  await q.chat();
  const b=deferred<Response>(),block="POST /v1/blocks";
  q.answers.set(block,()=>b.promise);
  box.keep({kind:"block",accountId:FRIEND},"quiet_owl");
  await press(app,"Try again");
  expect(q.sent.filter(k=>k===block)).toHaveLength(1);
  scope.bus.publish({v:1,eventId:"evt_"+"b".repeat(22),type:"block.applied",accountId:FRIEND} as never);
  await app.pass();expect(action(app,"Report message")).toBeDefined();
  const reads=()=>q.sent.filter(k=>k===friends).length,before=reads();
  q.data(friends,{items:[]});b.resolve(fail());await app.pass(1000);
  console.log("block",events,reads()-before,app.text().slice(0,80));
  expect(events).toEqual([false,true]);expect(reads()-before).toBe(2);
  expect(action(app,"Report message")).toBeUndefined();expect(box.getSnapshot()).toHaveLength(0);
 }finally{app.unmount()}
});
