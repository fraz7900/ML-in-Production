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
  await t.answer(1,true);
  await retry;
  empty(t.box);
  expect(during).toEqual({});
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
