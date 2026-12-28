import { Pool } from "../../projects/yaarian/node_modules/pg/esm/index.mjs";
import { migrate } from "../../projects/yaarian/services/backend/src/db.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import assert from "node:assert/strict";
export async function setup(name){
 assert.equal(process.env.NODE_ENV,'test'); assert.equal(process.env.DEPLOY_ENV,'test');
 const schema=name+process.pid;
 const url=new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6b2aa_test");
 url.searchParams.set("options","-c search_path="+schema);
 const pool=new Pool({connectionString:url.href, application_name:schema});
 const q=async (sql,p)=>(await pool.query(sql,p)).rows;
 await q("CREATE SCHEMA "+schema); await migrate(pool);
 async function report(command="check",erasing="all",opts={}){
   const lines=[];const code=await runEraseCommand(pool,[command],l=>lines.push(l),{erasing,...opts});
   assert(!/secret|private/i.test(lines.join(" ")));
   return {code,lines};
 }
 async function tick(){
   let clock=0; const words=[];
   const loop=createEraseLoop({pool,mode:'all',consentEra:1,warn:w=>words.push(w),now:()=>clock,pause:async ms=>{clock+=ms}});
   await loop.tick(); await loop.close(); return words;
 }
 return {q,pool,report,tick,url,schema};
}
