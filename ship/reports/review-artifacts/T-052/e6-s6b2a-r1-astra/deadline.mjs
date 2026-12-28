import {setup} from "./common.mjs";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
const {q,pool,url,schema}=await setup("limits");
const db=await pool.connect();
url.searchParams.set("application_name",schema+"cli");
function cli(command){
 const t=performance.now();
 const child=spawn(process.execPath,["--import","tsx","src/safety/erase/main.ts",command],{
 cwd:"projects/yaarian/services/backend",timeout:70000,
 env:{...process.env,DATABASE_URL:url.href,ERASING:"chats",NODE_ENV:"test",DEPLOY_ENV:"test"}});
 let stdout="",stderr="";
 child.stdout.on("data",x=>stdout+=x);child.stderr.on("data",x=>stderr+=x);
 return new Promise(resolve=>child.on("close",code=>{console.log({command,code,stdout,stderr,ms:performance.now()-t});resolve({code,stdout,stderr})}));
}
try{
 await db.query("BEGIN"); await db.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
 const done=cli("dry-run");
 await sleep(2500);
 console.log(await q("SELECT state,wait_event_type,mode,granted,count(*) FROM pg_stat_activity JOIN pg_locks USING(pid) WHERE datname=current_database() AND application_name=$1 GROUP BY 1,2,3,4",[schema+"cli"]));
 const res=await done;
 await db.query("ROLLBACK");
 await sleep(100);
 console.log("sessions left",await q("SELECT state FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1",[schema+"cli"]));
 await q("ALTER TABLE friend_requests RENAME TO private_secret");
 for(const cmd of ["check","dry-run"])assert.deepEqual(await cli(cmd),{code:1,stdout:"",stderr:"erase_failed\n"});
 assert.deepEqual(res,{code:1,stdout:"erase_timed_out\n",stderr:""});
}finally{await db.query("ROLLBACK");db.release();await pool.end()}
