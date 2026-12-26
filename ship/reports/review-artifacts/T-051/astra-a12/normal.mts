// Local lifecycle and accounting smoke check. From projects/yaarian with node --expose-gc --import tsx.
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {buildApp,startServer} from "../../projects/yaarian/services/backend/src/app.ts";
import {RateLimiter} from "../../projects/yaarian/services/backend/src/limits.ts";
import {Admission} from "../../projects/yaarian/services/backend/src/admission.ts";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a12_test");
assert(!process.env.DATABASE_URL && !process.env.REDIS_URL);
const db=await isolatedDatabase();
const app=buildApp(db);
const port=await startServer(app,0);
let slots=0,checks=0,acquires=0,answers=0,peak=0,current=0;
const original=Admission.prototype.acquire;
Admission.prototype.acquire=function(...args){slots++;return original.apply(this,args)};
const check=RateLimiter.prototype.check;
RateLimiter.prototype.check=function(...args){checks++;return check.apply(this,args)};
db.pool.on("acquire",()=>{acquires++});
app.server.on("connection",s=>{current++;peak=Math.max(current,peak);s.once("close",()=>current--)});
function sample(label){
 const {rss,heapUsed}=process.memoryUsage();
 console.log(label,{rss,heapUsed,current,peak,answers,slots,checks,acquires});
}
global.gc();sample("start");
const start=performance.now();
await Promise.all(Array.from({length:40},()=>new Promise(resolve=>{
  const socket=new WebSocket("ws://127.0.0.1:"+port+"/v1/events");
  socket.onopen=()=>{socket.close();throw Error("Unexpected success")};
  socket.onerror=()=>{answers++;if(answers===1)sample("first response");resolve()};
})));
await delay(250);
sample("after");global.gc();sample("after gc");
console.log("elapsed",performance.now()-start);
await app.close();
await db.close();
assert.deepEqual([answers,current,slots,checks,acquires],[40,0,0,0,0]);
