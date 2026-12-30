// Under the lock, run from repo root with Node 24. No real key or network.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
const src = readFileSync('projects/yaarian/scripts/try-server-logs.ts','utf8');
const start=src.indexOf("async function wrongRequests(");
const end=src.indexOf("// What the app",start);
assert(start>0 && end>start);
const body=stripTypeScriptTypes(src.slice(start,end));
const key="yr1_"+"x".repeat(43);
let seen=false;
const call=async (method,path,args)=>{
  if (path.includes("?")) {
    seen=true;
    // Do not emit the URL, token or body, even on an assertion failure.
    assert.equal(args.key===key,true);
    assert.equal(decodeURIComponent(path).includes(key),false,"TB1: the authorization credential also appears in the request URL");
    throw new Error("checked");
  }
  return {status:400};
};
const run=Function("call","mark","word",body+"\nreturn wrongRequests;")(call,(_,v)=>v,p=>p);
try { await run({a:{key}}); } catch(e) { if(e.message!=="checked") throw e; }
assert(seen);
