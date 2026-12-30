// Execute the real held() and cutShort() with controlled wall time and independent elapsed time.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
const proof = readFileSync("projects/yaarian/scripts/try-server-logs.ts","utf8");
const code = stripTypeScriptTypes(proof.slice(proof.indexOf("const LOCK ="),proof.indexOf("const now =")));
const factory = new Function("Date","psql","text","say","sleep","ROLE",code+"\nreturn {held,cutShort};");
async function run(end,step,cli) {
  let clock=0,finish;
  const reply=new Promise(resolve=>{finish=resolve});
  const {held,cutShort}=factory({now:()=>clock},async()=>({out:"234"}),()=>"",()=>reply,async()=>{},"review");
  const waiting=await held({});
  clock=9500;
  return cutShort(waiting,async()=>{
    clock=end+step;
    finish({status:500});
    await waiting.reply;
    clock=cli+step;
    return true;
  });
}
test("12 s server timeout rejected",async()=>assert.equal((await run(12020,0,12800)).under,false));
test("slow command return does not reject quick response",async()=>assert.equal((await run(9600,0,18000)).under,true));
test("10 s reply is conservatively rejected",async()=>assert.equal((await run(10000,0,10050)).under,false));
test("12 s server timeout rejected after wall clock steps back 3 s",async()=>assert.equal((await run(12020,-3000,12800)).under,false));
