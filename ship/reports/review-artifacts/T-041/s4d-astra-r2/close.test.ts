import {expect,it,vi,afterEach} from "../../projects/yaarian/node_modules/vitest/dist/index.js";
import {Redis} from "../../projects/yaarian/node_modules/ioredis/built/index.js";
import {buildApp} from "../../projects/yaarian/services/backend/src/app.js";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.js";
import * as db from "../../projects/yaarian/services/backend/src/db.js";
import * as era from "../../projects/yaarian/services/backend/src/consent/era.js";
import {Revocations} from "../../projects/yaarian/services/backend/src/auth/revocations.js";
function gate(){let open;const wait=new Promise<void>(r=>open=r);return {open,wait}}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks()});
function setup(ping=async()=>"PONG"){
 vi.spyOn(db,"migrate").mockResolvedValue(undefined);
 vi.spyOn(era,"enforceEraBarrier").mockResolvedValue({era:1,reset:false});
 vi.spyOn(Redis.prototype,"ping").mockImplementation(ping);
 const asked:string[]=[];
 const listen=gate(), waiting=gate();
 const pool={on(){},connect:async()=>({on(){},release(){},async query(){waiting.open();await listen.wait}}),
  query:async(sql)=>({rows:sql.includes("SELECT id, room_sid")?[{id:"call", room_sid:"r"}]:[]})};
 const media={rooms:async()=>{asked.push("rooms");return []},participants:async()=>{asked.push("participants");return []}};
 const config=readConfig({DEPLOY_ENV:"test",CALL_OCCUPANCY_ENABLED:"true"});
 const app=buildApp({pool,media,maintenance:true,config});
 return {app,asked,media,listen,waiting};
}
it("first preClose hook awaits an in-flight LISTEN",async()=>{
 vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
 const entered=gate();
 const original=Revocations.prototype.close;
 // Start LISTEN on the app's instance at entry to the earlier hook, as if a first events request was connecting.
 vi.spyOn(Revocations.prototype,"close").mockImplementation(async function(){
   const started=this.listen(); entered.open(); await original.call(this); await started;
 });
 const {app,asked,listen,waiting}=setup();
 await app.ready();await new Promise(r=>setImmediate(r));
 expect(asked).toEqual(["rooms","participants"]);
 const closed=app.close();
 try{
   await entered.wait; await waiting.wait;
   const before=asked.length;
   await vi.advanceTimersByTimeAsync(3000);
   expect(asked).toHaveLength(before);
 }finally{listen.open();await closed}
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
it("close waits for list and stops before participant query",async()=>{
 const {app,asked,media}=setup();
 const entered=gate(),reply=gate();
 media.rooms=async()=>{entered.open();await reply.wait;return []};
 await app.ready();await entered.wait;
 let done=false;const closing=app.close().then(()=>{done=true});
 await new Promise(r=>setImmediate(r));expect(done).toBe(false);
 reply.open();await closing;expect(asked).toEqual([]);
});
