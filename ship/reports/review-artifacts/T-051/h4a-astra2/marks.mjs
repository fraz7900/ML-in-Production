// Test the extra CLI marks that forms.test.ts does not supply.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {randomInt} from "node:crypto";
import assert from "node:assert/strict";
import {findMarks} from "../../projects/yaarian/scripts/server-logs-search.ts";
const proof = readFileSync("projects/yaarian/scripts/try-server-logs.ts","utf8");
const src=proof.slice(proof.indexOf('const marks:'),proof.indexOf('type Reply'))+
  proof.slice(proof.indexOf('async function signUp'),proof.indexOf('const writeBio'))+
  'await signUp(); return {marks,forwardedClient,forwardedProxy,claimed,caller};';
const AsyncFunction=(async()=>{}).constructor;
const run=new AsyncFunction("randomInt","secrets","invitationCode","need","register","writeBio",
  stripTypeScriptTypes("async function run(){\n"+src+"\n}").split("{").slice(1).join("{").trim().slice(0,-1));
const key="yr1_abcdefghijklmnopqrstuvwxyzabcdefghijklmn";
const id="sample-account-000000000";
const {marks,forwardedClient,forwardedProxy,claimed,caller}=await run(randomInt,[],async()=>0,x=>x,
  async()=>({json:{sessionToken:key,accountId:id}}),async()=>({}));
assert.equal(new Set([forwardedClient,forwardedProxy,claimed,caller]).size,4);
for(const [kind,text] of [["session key",key.slice(4,20)],["account id",id],["forwarded",forwardedClient],
    ["forwarded",forwardedProxy],["x-forwarded-for",claimed],["caller's address",caller]]){
  const found=findMarks(marks,[{container:"backend",text}]);
  assert(found.some(r=>r.kind===kind));
  console.log("found",kind);
}
