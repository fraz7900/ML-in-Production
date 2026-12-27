import {openScope} from "../src/sync/sessionScope";
import {safetyOutboxFor,unsentText} from "../src/viewmodel/safetyOutbox";
const held = (box: any) => Object.fromEntries(Object.entries(box).filter(([,v]) =>
  (v instanceof Map || v instanceof Set) && v.size).map(([k,v])=>[k,[...(v as any)]]));
function empty(box:any){
  expect(box.getSnapshot()).toEqual([]);
  expect(box.getWaitingThanks()).toBeNull();
  expect(box.said).toEqual([]);
  expect(held(box)).toEqual({});
}
test.each(["m1","chat","profile","call"] as const)("S draft edit on mounted %s",async at=>{
  const t = scoped(), f = t.form(at);
  f.type(WORDS);
  expect(t.draft(at)).toBe(WORDS);
  await t.scope.drain();
  f.type(CHANGED);
  expect(t.draft(at)).toBe("");
  empty(t.box);
  f.unmount();
  empty(t.box);
});
test.each(["report","block"])("S stale mounted %s action",async kind=>{
  const t = scoped(), f = t.form("m1");
  f.type(WORDS);
  f.advanceGuard();
  if (kind==="block") { f.press("Block"); f.advanceGuard(); }
  const tap = f.button(kind==="block"?"Block":"Send report")!;
  expect(tap.disabled).not.toBe(true);
  await t.scope.drain();
  empty(t.box);
  tap.onPress!();
  await jest.advanceTimersByTimeAsync(0);
  f.unmount();
  expect(t.fetchImpl).toHaveBeenCalledTimes(0);
  expect(t.box.getReportOnWay()).toBe(false);
  console.log("after stale action",kind,Object.keys(held(t.box)),JSON.stringify(held(t.box)).includes(WORDS));
  empty(t.box);
});
test("S reenter close on retry publication",async()=>{
  const {t,form} = sent("m1");
  await t.timeout();
  form.unmount();
  expect(t.box.getSnapshot()).toHaveLength(1);
  const off=t.box.subscribe(()=>{if(t.box.getReportOnWay()){off(); t.box.close(); empty(t.box);}});
  const retry=t.box.retry(FRIEND);
  const during=held(t.box);
  console.log("during retry",Object.keys(during),JSON.stringify(during).includes(WORDS));
  if(t.replies[1])await t.answer(1,true);
  await retry;
  empty(t.box);
  expect(during).toEqual({}); expect(t.fetchImpl).toHaveBeenCalledTimes(1);
});
test.each(["first","last","bothAfter","neither"] as const)("S equal receipt %s",async order=>{
  const {t,form}=sent("m1");
  await t.timeout();
  form.unmount();
  const retry=t.box.retry(FRIEND);
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  if(order==="first") {
    await t.answer(0);
    expect(t.box.getWaitingThanks()).not.toBeNull();
  }
  t.box.close();
  empty(t.box);
  if(order==="bothAfter")await t.answer(0);
  await t.answer(1,order==="bothAfter");
  await retry;
  if(order==="last")await t.answer(0);
  empty(t.box);
});
test.each(["500","400","none","ok","late","equal"] as const)("S open retry %s",async how=>{
  const {t,form}=sent("m1");
  await t.timeout();
  form.unmount();
  const line=()=>unsentText(t.box.getSnapshot()[0]!);
  const before=line();
  expect(before).toContain("Try again");
  const retry=t.box.retry(FRIEND);
  expect(t.box.getReportOnWay()).toBe(true);
  expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  if(how==="equal")await t.answer(0);
  if(how==="none" || how==="late")await t.timeout();
  else if(how==="400")t.replies[1]!.resolve(jsonResponse({error:"invalid_request"},400));
  else await t.answer(1,how==="ok");
  await retry;
  expect(t.box.getReportOnWay()).toBe(false);
  if(!["equal","ok"].includes(how)){
    expect(line()).toBe(before);
    expect(t.box.getWaitingThanks()).toBeNull();
    expect(t.draft("m1")).toBe(WORDS);
    if(how!=="late")return;
    await t.answer(1);
  }
  expect(t.box.getSnapshot()).toEqual([]);
  expect(t.draft("m1")).toBe("");
  expect(t.box.getWaitingThanks()).toEqual({id:1,said:false});
});
test.each(["ok","failed"] as const)("S controller block %s",async outcome=>{
  const t=world(), f=t.form("chat");
  f.advanceGuard();
  await confirmBlock(f.press,f.advanceGuard);
  await t.timeout();
  f.unmount();
  const control=deferred<"ok"|"failed">();
  const peer=jest.fn(()=>control.promise);
  const retry=t.box.retry(FRIEND,peer);
  expect(peer).toHaveBeenCalledTimes(1);
  t.box.close();
  control.resolve(outcome);
  await retry;
  empty(t.box);
});

function fixture() {
 const lateSuccess=new Set(), api={lateSuccess,report:jest.fn(async()=>{}),block:jest.fn(async()=>{})};
 const box=new SafetyOutbox(api as never,new EventBus());
 const make=(text:string)=>({kind:"report",report:{...TARGETS.m1,targetAccountId:FRIEND,category:"harassment",text}} as const);
 const a=make(WORDS), b=make(CHANGED), block={kind:"block",accountId:FRIEND} as const;
 const keep=(req:any)=>{const s=box.started(req);box.settled(s); box.failed(req,Error());box.show(req,"One",s,"chat")};
 return {box,api,a,b,block,keep};
}
test("S older and Block during hold, changed draft, concurrent retry, fresh scope",async()=>{
 const {box,api,a,b,block,keep}=fixture();
 keep(a);keep(b);keep(block);box.setDraft(FRIEND,"fresh"); box.hold();
 expect(box.getSnapshot()[0]?.requests).toEqual([a,b,block]);
 await Promise.all([box.retry(FRIEND),box.retry(FRIEND)]);
 expect(api.report.mock.calls).toEqual([[b.report]]);
 expect(api.block.mock.calls).toEqual([[{accountId:FRIEND}]]);
 expect(box.getSnapshot()[0]?.requests).toEqual([a]);
 expect(box.getSnapshot()[0]?.earlier).toBe(true);
 expect(box.draft(FRIEND)).toBe("fresh");
 expect(box.getWaitingThanks()).toEqual({id:1,said:false});
 const late=[...api.lateSuccess][0]; box.close();
 const next=new SafetyOutbox(api as never,new EventBus()); (late as any)(a); empty(box);empty(next);
});
test("S stale submit during drain with an outstanding report",async()=>{
 const t=scoped(),f=t.form("m1"); f.type(WORDS); f.advanceGuard();
 const gate=deferred<void>();
 t.scope.owned("wait",()=>({finish:()=>gate.promise,close:()=>{}}));
 const tap=f.button("Send report")!;
 expect(tap.disabled).not.toBe(true);
 tap.onPress!();
 expect(t.fetchImpl).toHaveBeenCalledTimes(1);
 expect(t.box.getReportOnWay()).toBe(true);
 f.advanceGuard();
 const draining=t.scope.drain();
 await jest.advanceTimersByTimeAsync(0);
 expect(t.scope.state).toBe("draining");
 const flag=t.box.getReportOnWay();
 tap.onPress!();
 const calls=t.fetchImpl.mock.calls.length;
 console.log("drain retry",flag,calls, calls===2 && t.fetchImpl.mock.calls[0][1]?.body===t.fetchImpl.mock.calls[1][1]?.body);
 gate.resolve();await draining;
 await t.answer(0);if(calls===2)await t.answer(1);
 f.unmount(); empty(t.box);expect(calls).toBe(1);
});
test("S close at started toBox",()=>{
 const {box,a}=fixture();const off=box.subscribe(()=>{off();box.close()});
 const s=box.started(a);box.settled(s);box.keep(a,"One",s);
 console.log("started toBox",s,Object.keys(held(box)));empty(box);
});
test("S close at attempt publication",async()=>{
 const {box,api,a,keep}=fixture();keep(a);box.hold();
 const off=box.subscribe(()=>{if(box.messageReported(a.report.messageId)){off();box.close()}});
 await box.retry(FRIEND); empty(box); console.log("attempt sends",api.report.mock.calls.length);
 expect(api.report).not.toHaveBeenCalled();
});
test("S close on mixed report notice",async()=>{
 const {box,api,a,block,keep}=fixture();keep(a);keep(block);box.hold();
 const off=box.subscribe(()=>{if(box.getReportOnWay()){off();box.close()}});
 const retry=box.retry(FRIEND);
 expect(api.block).toHaveBeenCalledTimes(1);expect(api.report).not.toHaveBeenCalled();
 await retry;expect(box.getReportOnWay()).toBe(false);empty(box);
});
test.each(["timeout","failure","success"])("S first during drain and release on %s",async how=>{
 const t=scoped(), f=t.form("m1"); f.type(WORDS); f.advanceGuard();
 const gate=deferred<void>();
 t.scope.owned("wait",()=>({finish:()=>gate.promise,close:()=>{}}));
 const tap=f.button("Send report")!;
 const draining=t.scope.drain();
 expect(t.scope.state).toBe("draining");
 tap.onPress!();f.advanceGuard();tap.onPress!();
 expect(t.fetchImpl).toHaveBeenCalledTimes(1);
 expect(JSON.parse(t.fetchImpl.mock.calls[0][1].body).text).toBe(WORDS);
 expect(t.box.getReportOnWay()).toBe(true);
 if(how==="timeout")await t.timeout();else await t.answer(0,how==="success");
 gate.resolve();await draining;
 expect(t.box.getReportOnWay()).toBe(false);f.unmount();empty(t.box);
});

