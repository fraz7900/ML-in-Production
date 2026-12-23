// Run with vitest --globals
import {Redis} from "../../projects/yaarian/node_modules/ioredis/built/index.js";
import {buildApp} from "../../projects/yaarian/services/backend/src/app.js";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.js";
import * as db from "../../projects/yaarian/services/backend/src/db.js";
import * as era from "../../projects/yaarian/services/backend/src/consent/era.js";
import {Revocations} from "../../projects/yaarian/services/backend/src/auth/revocations.js";
const captured=vi.hoisted(()=>({instance:undefined}));
vi.mock("../../projects/yaarian/services/backend/src/auth/revocations.js",async importOriginal=>{
 const mod=await importOriginal();
 return {...mod,Revocations:class extends mod.Revocations{
  constructor(...args){super(...args);captured.instance=this}
 }};
});
function gate(){let open;const wait=new Promise<void>(r=>open=r);return {open,wait}}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks()});
function setup(ping=async()=>"PONG",sweep=false){
 vi.spyOn(db,"migrate").mockResolvedValue(undefined);
 vi.spyOn(era,"enforceEraBarrier").mockResolvedValue({era:1,reset:false});
 vi.spyOn(Redis.prototype,"ping").mockImplementation(ping);
 const asked:string[]=[];
 const listen=gate(), waiting=gate();
 const pool={on(){},connect:async()=>({on(){},release(){},async query(sql){if(String(sql).startsWith("LISTEN ")){waiting.open();await listen.wait}return {rows:[]}}}),
  query:async(sql)=>({rows:sql.includes("SELECT id, room_sid")?[{id:"call", room_sid:"r"}]:[]})};
 const media={rooms:async()=>{asked.push("rooms");return []},participants:async()=>{asked.push("participants");return []}};
 const config=readConfig({DEPLOY_ENV:"test",CALL_OCCUPANCY_ENABLED:"true"});
 const app=buildApp({pool,media,maintenance:true,config:{...config,LIVEKIT_SWEEP_ENABLED:sweep}});
 return {app,asked,media,listen,waiting};
}
it("first preClose hook awaits an in-flight LISTEN",async()=>{
 vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
 const entered=gate();
 const {app,asked,listen,waiting}=setup();
 const original=captured.instance.close.bind(captured.instance);
 vi.spyOn(captured.instance,"close").mockImplementation(()=>{entered.open();return original()});
 await app.ready();await new Promise(r=>setImmediate(r));
 expect(asked).toEqual(["rooms","participants"]);
 const listening=captured.instance.listen();
 await waiting.wait;
 await vi.advanceTimersByTimeAsync(2970);
 const closed=app.close();
 try{
   await entered.wait; await waiting.wait;
   const before=asked.length;
   await vi.advanceTimersByTimeAsync(30);
   expect(asked).toHaveLength(before);
 }finally{listen.open();await listening;await closed}
});
it("close called before Redis ping returns",async()=>{
 const ping=gate(),pong=gate();
 const {app,asked}=setup(async()=>{ping.open();await pong.wait;return "PONG"});
 const ready=app.ready();
 await ping.wait;
 const closed=app.close();
 await new Promise(r=>setImmediate(r));
 pong.open();await ready;await closed;
 expect(asked).toEqual([]);
});
it("close before ready",async()=>{const {app,asked}=setup();await app.close();expect(asked).toEqual([])});
it("a later preClose hook cannot extend polling",async()=>{
 vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
 const {app,asked,listen}=setup();
 listen.open();
 const entered=gate(),release=gate();
 app.addHook("preClose",async()=>{entered.open();await release.wait});
 await app.ready();await new Promise(r=>setImmediate(r));
 const closing=app.close();
 try{
   await entered.wait;expect(asked).toHaveLength(2);
   await vi.advanceTimersByTimeAsync(3000);expect(asked).toHaveLength(2);
 }finally{release.open();await closing}
});
it("late ping after timeout starts older timers only",async()=>{
 const ping=gate(),pong=gate();
 const {app,asked}=setup(async()=>{ping.open();await pong.wait;return "PONG"},true);
 vi.useFakeTimers({toFake:["setTimeout","clearTimeout","setInterval","clearInterval"]});
 const ready=Promise.resolve(app.ready()).then(()=>"ready",()=>"timed out");
 await ping.wait;await vi.advanceTimersByTimeAsync(11000);
 expect(await ready).toBe("timed out");
 await app.close();
 const intervals=vi.spyOn(globalThis,"setInterval");
 pong.open();await new Promise(r=>setImmediate(r));
 console.log("late intervals",intervals.mock.calls.map(args=>args[1]),asked);
 expect(intervals.mock.calls.length).toBe(3);
});
it("close waits for list and stops before participant query",async()=>{
 const {app,asked,media}=setup();
 const entered=gate(),reply=gate();
 media.rooms=async()=>{entered.open();await reply.wait;return []};
 await app.ready();await entered.wait;
 let done=false;const closing=app.close().then(()=>{done=true});
 await new Promise(r=>setImmediate(r));expect(done).toBe(false);
 reply.open();await closing;expect(asked).toEqual([]);
});
