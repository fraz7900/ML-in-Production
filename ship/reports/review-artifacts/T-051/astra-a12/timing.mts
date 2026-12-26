// From projects/yaarian, with the review DB and DEPLOY_ENV=test. No changes to pg or Redis configuration.
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {buildApp,startServer} from "../../projects/yaarian/services/backend/src/app.ts";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a12_test");
assert(!process.env.DATABASE_URL && !process.env.REDIS_URL);
for(const mode of process.argv.slice(2).length?process.argv.slice(2):["slow","stop"]) {
  const db=await isolatedDatabase();
  const app=buildApp(db);
  const port=await startServer(app,0);
  const made=await app.inject({method:"POST",url:"/v1/accounts",payload:{installId:randomUUID(),handle:"slow_reader",clientVersion:"2.0.0",acceptedTermsVersion:"2026-12-16",declaredAdult:true}});
  assert.equal(typeof made.json().sessionToken,"string");
  const start=performance.now();
  const stamp=(...args)=>console.log(mode,Math.round(performance.now()-start),...args);
  let signal;
  const entered=new Promise(resolve=>signal=resolve);
  let done;
  const listened=new Promise(resolve=>done=resolve);
  const get=db.pool.connect.bind(db.pool);
  let index=0;
  const later=mode==="slow";
  db.pool.connect=async function(){
    const client=await get();
    const at=++index;
    const raw=client.query.bind(client);
    if(later) await delay(2200);
    stamp("connect",at);
    return new Proxy(client,{get(target,key){
      if(key==="query") return async (...args)=>{
        const text=String(args[0].text??args[0]);
        const listen=text.startsWith("LISTEN");
        stamp("begin",text.trim().split(/\s/)[0]);
        if(listen)signal();
        const reply=await raw(...args);
        await delay(listen?11600:later?1350:0);
        stamp("success",text.trim().split(/\s/)[0]);
        if(listen && !text.includes("yaarian_session_revocation"))done();
        return reply;
      };
      const v=target[key];
      return typeof v==="function"?v.bind(target):v;
    }});
  };
  const ws=new WebSocket("ws://127.0.0.1:"+port+"/v1/events",["yaarian.v1",made.json().sessionToken]);
  ws.onopen=()=>{stamp("opened");ws.close()};
  ws.onerror=()=>stamp("handshake ended without opening");
  await entered;
  if(later) {await listened;await delay(300)}
  stamp("closing");
  try {await app.close();stamp("close resolved")} catch(error) {stamp("close rejected",error.code)}
  await listened;
  await delay(200);
  stamp("stopped",db.pool.totalCount-db.pool.idleCount,"leased");
  db.pool.connect=get;
  await db.close();
}
