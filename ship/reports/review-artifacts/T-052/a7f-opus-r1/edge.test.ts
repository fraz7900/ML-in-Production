import {app, fakes, unfake, press, turn, pass, DEL, deferred, no, ok, reach, said, KEY, sessionOf, toDelete, type Screen} from "./app";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {memoryStorage} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
let roots:Screen[]=[];
beforeEach(()=>{fakes(); roots=[]});
afterEach(()=>{roots.forEach(s=>s.render(null)); unfake();});
async function open(){
 const a=await app(); const s=await a.start(); roots.push(s);
 await press(s,"Settings");
 const start=performance.now();
 await press(s,"Delete my account");
 expect(s.errors).toEqual([]);
 return {a,s,start};
}
test.each([-3000,3000])("short press entirely inside guard with system clock adjustment %i",async(delta)=>{
 const original=Date.now;
 let offset=0;
 jest.spyOn(Date,"now").mockImplementation(()=>original()+offset);
 const {a,s,start}=await open();
 offset=delta;
 const elapsed=performance.now()-start;
 expect(elapsed).toBeLessThan(500);
 await press(s,"Delete for good");
 console.log({elapsed,sent:a.count(DEL),news:s.text().includes("Your account is deleted")});
 expect(a.count(DEL)).toBe(0);
});
test("press starts inside guard, released outside",async()=>{
 const {a,s,start}=await open();
 const p=s.button("Delete for good")!.props;
 const e={persist(){},currentTarget:{measure(){}},nativeEvent:{pageX:40,pageY:50}};
 expect(p.onStartShouldSetResponder()).toBe(true);
 const down=performance.now()-start;
 expect(down).toBeLessThan(500);
 p.onResponderGrant(e); await pass(525); p.onResponderRelease(e); await turn();
 console.log({down,sent:a.count(DEL)});
 expect(a.count(DEL)).toBe(0);
});
test("two screens, decline the unresolved deletion on the other",async()=>{
 const {a,s}=await open(); const second=await a.start();roots.push(second);
 await pass(520);a.answers.set(DEL,()=>no(503,"unavailable"));
 await press(s,"Delete for good");expect(second.button("Not now")).toBeDefined();
 await press(second,"Not now");console.log("first",reach(s).buttons,"second",reach(second).buttons);
 expect(s.errors).toEqual([]);
 expect(a.count(DEL)).toBe(1);
 expect(!!s.button("Delete for good")).toBe(false);
});
test("incoming behind cover, decline immediately when revealed",async()=>{
 const {a,s}=await open(); await pass(520);
 const wait=deferred<Response>();a.answers.set(DEL,()=>wait.promise);
 await press(s,"Delete for good");await a.ring();await pass(550);
 expect(reach(s).buttons.some(x=>x.includes("Decline"))).toBe(false);
 console.log("speech behind cover",said.slice(-2));
 const start=performance.now();wait.resolve(no(503,"unavailable"));await turn();await turn();
 expect(reach(s).buttons).toContain("Decline");
 expect(performance.now()-start).toBeLessThan(500);
 await press(s,"Decline");console.log(a.lines(),a.calls().controller.snapshot().phase);
 expect(a.calls().controller.snapshot().phase).toBe("incomingRinging");
});
test("a held refusal with 200 leaves no old key for the next registration",async()=>{
 const {a,s}=await open(); await pass(520);
 const wait=deferred<Response>();a.answers.set(DEL,()=>wait.promise);
 const old=a.auth.token()!; const scope=a.owner.scopes.current()!;const box=safetyOutboxFor(scope)!;
 box.keep({kind:"block",accountId:sessionOf("B").accountId},"someone");
 await press(s,"Delete for good");a.die(old);await a.auth.checkAccount();wait.resolve(ok());await turn();await turn();
 expect(box.getSnapshot()).toHaveLength(0);expect(a.disk.data.has(KEY)).toBe(false);
 await a.auth.register({handle:"fresh_one",declaredAdult:true,acceptedTerms:true});await turn();
 expect(a.auth.token()===sessionOf("B").sessionToken).toBe(true);
 expect(Object.values(a.auth).includes(old)).toBe(false);
});
test("a backup with a dead key ends, never asks to delete",async()=>{
 const disk=memoryStorage({[KEY]:JSON.stringify(sessionOf("A"))});
 const a=await app({storage:disk});a.die(sessionOf("A").sessionToken);
 const s=await a.start();roots.push(s);expect(a.count(DEL)).toBe(0);
 expect(a.auth.getView().state.kind).toBe("signedOut");
 expect(s.text()).toContain("can no longer open");expect(disk.data.has(KEY)).toBe(false);
});
test("a hung clear after 200",async()=>{
 const {a,s}=await open(); await pass(520);
 const wait=deferred<void>();a.disk.gates.set("delete "+KEY,wait.promise);
 await press(s,"Delete for good");expect(a.disk.log).toContain("delete "+KEY);
 await pass(10500);
 const stalled=a.auth.getView().state; const words=s.text();
 wait.resolve();await turn();expect(s.text()).toContain("Your account is deleted");
 console.log(stalled,words);
 expect(words.length).toBeGreaterThan(0);
},15000);
