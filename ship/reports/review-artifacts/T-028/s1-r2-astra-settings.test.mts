// Rename to settings.test.mts and copy to the Yaarian root of a scratch copy with dependencies and built shared package.
// Run node --import tsx settings.test.mts. No network, server, or real accounts.
import assert from "node:assert/strict";
import test from "node:test";
import { registerConsent } from "./services/backend/src/consent/routes.ts";
import { ApiClient } from "./apps/mobile/src/api/client.ts";
import { CallSettingsWriter } from "./apps/mobile/src/session/callSettingsWriter.ts";
const clean = { receiveCalls: false, quietHours: null };
const input = { ...clean, revision: 7 };
const token = "yr1_" + "t".repeat(43);
test("settings PUT rejects reply-only revision before the update", async () => {
  let handler, writes = 0;
  const pool = { async query(sql, args) {
    if (sql.includes("FROM sessions")) return { rows: [{ accountId: "self", expiresAt: new Date(1), checkedAt: new Date(0) }] };
    assert.match(sql, /UPDATE accounts/);
    writes++;
    return { rows: [{receiveCalls: args[1], quietHours: args[2]}] };
  }};
  registerConsent({get(){}, put(path,fn){if(path==="/v1/me/call-settings") handler=fn;}}, {pool});
  const put = body => handler({headers:{authorization:"Bearer "+token},body});
  assert.deepEqual(await put(clean),clean);
  writes=0;
  const result = await put(input).catch(e=>({status:e.status,code:e.code}));
  assert.deepEqual({writes,result},{writes:0,result:{status:400,code:"invalid_request"}});
});
test("mobile rejects settings revision before fetch", async () => {
  let sent;
  const api=new ApiClient({baseUrl:"",getToken:()=>token,fetchImpl:async (_,init)=>{
    sent=JSON.parse(init.body);
    return {ok:true,status:200,json:async()=>clean};
  }});
  await api.setCallSettings(clean);
  assert.deepEqual(sent,clean);
  sent=undefined;
  const rejected=await api.setCallSettings(input).then(()=>false,e=>e.name==="ZodError");
  assert.deepEqual({sent,rejected},{sent:undefined,rejected:true});
});
test("normal writer does not copy a GET revision", async () => {
  let sent;
  const writer=new CallSettingsWriter({getCallSettings:async()=>({...input,receiveCalls:true}),setCallSettings:async body=>{sent=body;return clean;}});
  await writer.update(()=>({receiveCalls:false}));
  assert.deepEqual(sent,clean);
});
