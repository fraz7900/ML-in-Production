#!/bin/bash
# Run from projects/yaarian/services/backend
set -eu
DEPLOY_ENV=test CONSENT_ERA=1 node --import tsx --input-type=module <<'JS'
import {isolatedDatabase} from "./src/test-db.ts";
import {enforceEraBarrier,readServingEra,EraBarrierBlocked} from "./src/consent/era.ts";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {Pool} from "pg";
const db=await isolatedDatabase();
const pool=new Pool({connectionString:db.config.DATABASE_URL,max:1,statement_timeout:16789,lock_timeout:1934});
const settings=async()=> (await pool.query("select pg_backend_pid(), current_setting('statement_timeout') as statement, current_setting('lock_timeout') as lock")).rows[0];
let stop=false,writes=0,loops=[];
try {
 const before=await settings();
 console.log(before);
 for (const budget of [-1,0]) for(const era of [1,2]){
   await assert.rejects(enforceEraBarrier(pool,era,{lockTimeoutMs:budget}),e=>e instanceof EraBarrierBlocked && e.cause.message==="consent_era_lock_budget_spent");
   assert.deepEqual(await settings(),before);
 }
 console.log("spent budgets rejected");
 await enforceEraBarrier(pool,1);
 assert.deepEqual(await settings(),before);
 async function writer(){
   const c=await db.pool.connect();
   try {while(!stop){
     await c.query("BEGIN"); await readServingEra(c,1); await delay(300); await c.query("COMMIT"); writes++;
   }} finally {await c.query("ROLLBACK"); c.release()}
 }
 loops.push(writer()); await delay(150); loops.push(writer()); await delay(100);
 await assert.rejects(enforceEraBarrier(pool,2,{lockTimeoutMs:500}),e=>e instanceof EraBarrierBlocked && e.cause.code==="57014");
 assert.deepEqual(await settings(),before);
 const start=performance.now();
 const child=spawn(process.execPath,["--import","tsx","src/index.ts"],{env:{...process.env,DATABASE_URL:db.config.DATABASE_URL,REDIS_URL:db.config.REDIS_URL,PORT:"0",CONSENT_ERA:"2"},timeout:16000});
 let output="";
 child.stderr.on("data",b=>output+=b);
 const [code]=await once(child,"close");
 const elapsed=Math.round(performance.now()-start);
 stop=true; await Promise.all(loops);
 const era=(await pool.query("select era::text from consent_era")).rows[0].era;
 console.log({writes,elapsed,code,output,era});
 assert.deepEqual({code,output,era},{code:1,output:"consent_era_blocked\n",era:"1"});
 assert(elapsed<10000);
 await enforceEraBarrier(pool,2);
 assert.deepEqual(await settings(),before);
 console.log("same session after success and rollback",await settings());
} finally {stop=true;await Promise.allSettled(loops);await pool.end();await db.close()}
JS
