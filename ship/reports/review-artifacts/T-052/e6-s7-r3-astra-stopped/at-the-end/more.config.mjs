import {appendFileSync} from "node:fs";
const E="src/safety/erase/";
const faults={
  7: [[E + "call-step.ts", `["room_provisioning", "call_id", "started_at", ""],
  ["livekit_inbox", "room_name", "received_at", " AND state = 'pending'"]]`, `["room_provisioning", "call_id", "started_at", ""]]`]],
  // a held request is never erased
  8: [[E + "ended.ts", "`(${requestUnknownSql(request, line)} AND", "`(NOT ${request}.held AND ${requestUnknownSql(request, line)} AND"]],
  11: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`LEAST("]],
  // its chats never end for good
  12: [[E + "ended.ts", `  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_a),
  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_b),`, ""]],
  // the clock instead of the line
  13: [[E + "ended.ts", `"(SELECT line FROM erase_line WHERE id = 1)"`, `"(statement_timestamp() - interval '48 hours')"`]],

  twentyMinutes: [["src/friends.ts", "SELECT *, clock_timestamp() AS as_of FROM friend_requests r", "SELECT r.id, r.sender, r.recipient, r.intro_prompt_id, r.intro_language, r.intro_interest, r.status, r.created_at, r.held, r.expires_at + CASE WHEN EXISTS (SELECT 1 FROM accounts x WHERE x.id IN (r.sender, r.recipient) AND x.status = 'closed') THEN interval '20 minutes' ELSE interval '0' END AS expires_at, clock_timestamp() AS as_of FROM friend_requests r"]],
 declineAbsent:[[E+"s7-cases.test.ts",'await w.request(A, B, "decline");','console.log("no request made");']],
 declineAbsentBad:[[E+"s7-cases.test.ts",'await w.request(A, B, "decline");','console.log("no request made");'],["src/auth/replace.ts","WHEN a.status <> 'closed'\n    AND EXISTS","WHEN EXISTS"]],
 late:[ [E+"ended.ts",'"(SELECT line FROM erase_line WHERE id = 1)"', '"(SELECT line - interval \'1 hour\' FROM erase_line WHERE id = 1)"'] ],
 slow:[[E+"test-s7-world.ts","const reply = await raw(...of);","await new Promise(r=>setTimeout(r,35));const reply = await raw(...of);"]],
};
const marks="/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/more.log";
const plant=name=>({name:"last",enforce:"pre",transform(code,id){
 const file=id.split("?")[0];
 let src=code;
 for(const [target,from,to] of faults[name]){
  if(!file.endsWith("/services/backend/"+target))continue;
  if(src.split(from).length!==2)throw Error(name+" missing/duplicate "+from);
  src=src.replace(from,()=>to);
 }
 if(src===code)return;
 src+='\nimport {appendFileSync as proof} from "node:fs"; proof('+JSON.stringify(marks)+','+JSON.stringify(name+" loaded "+file+"\n")+');\n';
 return {code:src,map:null};
}});
const cases=["safety/erase/s7-cases.test.ts"];
const older={7:"call-step",8:"friend-request-end",11:"profile-step",12:"ended",13:"f7-clock"};
const olderPath=n=>(Number(n)===8?"":"safety/erase/")+older[n]+".test.ts";
const files={late:[olderPath(8),olderPath(11),"safety/erase/chat-step.test.ts","safety/erase/reports-by-line.test.ts"],
 slow:["safety/erase/s7-model.test.ts"],twentyMinutes:["safety/erase/s7-worlds.test.ts"],declineAbsent:cases,declineAbsentBad:cases};
export default {root:process.cwd(),test:{projects:process.env.FAULTS.split(",").map(name=>({
 root:process.cwd(),plugins:[plant(name)],test:{name,dir:"src",include:files[name]??[olderPath(name)],testTimeout:60000,hookTimeout:30000}
}))}};
