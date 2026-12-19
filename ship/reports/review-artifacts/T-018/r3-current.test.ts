// Copy to archived c1a02a2 apps/mobile/__tests__ after running clean checks.
// npm test -- --runInBand --runTestsByPath __tests__/r3-current.test.ts
import { CallConsentState } from "@yaarian/shared";
import { ConsentSync } from "../src/viewmodel/consentSync";
import { FRIENDSHIP } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";
import { CallSettingsWriter } from "../src/session/callSettingsWriter";
import type { CallSettings } from "@yaarian/shared";
const state = (mine:boolean, mutual=false) => CallConsentState.parse({friendshipId:FRIENDSHIP,warmedUp:true,mine,mutual});
const tick = () => new Promise(resolve=>setImmediate(resolve));
function start(){
  const gets: ReturnType<typeof deferred<CallConsentState>>[]=[];
  const puts: ReturnType<typeof deferred<CallConsentState>>[]=[];
  function send(queue:typeof gets){ const r=deferred<CallConsentState>(); queue.push(r); return r.promise; }
  const sync=new ConsentSync({getCallConsent:()=>send(gets),setCallConsent:()=>send(puts)},FRIENDSHIP);
  return {sync, gets, puts};
}
it("F12 proposed fixture in PR must parse",()=>{state(false,true)});
it.each([true,false])("F12 valid first-ever GET and refresh, newest first %s",async newestFirst=>{
  const {sync,gets}=start();
  const loads=[sync.load(),sync.load()];
  for(const i of newestFirst?[1,0]:[0,1]){
    gets[i]!.resolve(state(true,i===1)); await loads[i];
    if(i===1)expect(sync.getSnapshot().server).toEqual(state(true,true));
  }
  expect(sync.getSnapshot().server).toEqual(state(true,true));
});
async function writing(){
  const t=start(); const p=t.sync.load(); t.gets[0]!.resolve(state(false)); await p;
  t.sync.flip(true); await tick(); expect(t.puts).toHaveLength(1);
  return t;
}
it("F14a OQ-1 proposal", async ()=>{
  const {sync,gets,puts}=await writing();
  sync.onEvent(state(true,true)); puts[0]!.resolve(state(true)); await tick();
  expect(gets).toHaveLength(2);
  expect(sync.getSnapshot().server).toEqual(state(true));
  gets[1]!.resolve(state(true,true)); await tick();
  expect(sync.getSnapshot().view.note).toBe("you can both call");
});
it("F14b OQ-2 proposal", async ()=>{
  const {sync,gets,puts}=await writing();
  puts[0]!.reject(new Error("offline")); await tick(); expect(gets).toHaveLength(2);
  sync.onEvent(state(true,true)); gets[1]!.resolve(state(false)); await tick();
  expect(gets).toHaveLength(3);
  expect(sync.getSnapshot().server).toEqual(state(false));
  gets[2]!.resolve(state(true,true)); await tick();
  expect(sync.getSnapshot().server).toEqual(state(true,true));
});
it("F14 OQ-1/2 no transient event confirmation",async ()=>{
  const {sync}=await writing(); sync.onEvent(state(true,true));
  expect(sync.getSnapshot().server).toEqual(state(false));
});
it("F13b queue null while Q1 pending on current writer",async()=>{
  const q={startUtcMinute:120,endUtcMinute:180};
  const gate=deferred<CallSettings>();
  let current:CallSettings={receiveCalls:true,quietHours:null};
  const sent:CallSettings[]=[];
  const writer=new CallSettingsWriter({getCallSettings:async()=>current,setCallSettings:async body=>{
    sent.push(body); current=sent.length===1?await gate.promise:body; return current;
  }});
  const a=writer.update(()=>({quietHours:q})); await tick(); expect(sent).toHaveLength(1);
  const b=writer.update(()=>({quietHours:null})); await tick(); expect(sent).toHaveLength(1);
  gate.resolve(sent[0]!); await Promise.all([a,b]);
  expect(sent.map(x=>x.quietHours)).toEqual([q,null]);
});
