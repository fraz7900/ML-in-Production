import {app,fakes,unfake,Socket} from "./app";
import {mount} from "./mount";
beforeEach(()=>fakes());afterEach(()=>{jest.useRealTimers();unfake()});
const step=async(ms=0)=>{await jest.advanceTimersByTimeAsync(ms);for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
const status="GET /v1/account/status";
test("third refusal, 5 second spread, active, suspended on 6 minute repeat, active on return",async()=>{
 const a=await app();jest.spyOn(Math,"random").mockReturnValue(0.5);
 jest.useFakeTimers({doNotFake:["nextTick","queueMicrotask","setImmediate"]});
 const s=mount(a.element);
 try{
 await step();
 for(const ms of [4000,2500,4999]){Socket.all.at(-1).onclose();await step(ms)}
 expect(a.count(status)).toBe(0);await step(1);expect(a.count(status)).toBe(1);
 a.server.barred={status:"suspended",until:null,reason:"spam"};
 await step(359999);expect(a.count(status)).toBe(1);expect(a.auth.getView().barred).toBeNull();
 await step(1);expect(a.count(status)).toBe(2);expect(a.auth.getView().barred).not.toBeNull();
 a.server.barred=null;void a.front();await step(25);expect(a.count(status)).toBe(3);expect(a.auth.getView().barred).toBeNull();
 expect(s.errors).toEqual([]);
 }finally{s.render(null)}
});
test("boundary observation: two failed connections then no callback from the third",async()=>{
 const a=await app();jest.spyOn(Math,"random").mockReturnValue(0.5);
 jest.useFakeTimers({doNotFake:["nextTick","queueMicrotask","setImmediate"]});
 const s=mount(a.element);
 try{
 await step();a.server.barred={status:"suspended",until:null,reason:"spam"};
 for(const ms of [4000,2500]){Socket.all.at(-1).onclose();await step(ms)}
 expect(Socket.all).toHaveLength(3);await step(900000);
 expect(a.count(status)).toBe(0);expect(a.auth.getView().barred).toBeNull();
 }finally{s.render(null)}
});
