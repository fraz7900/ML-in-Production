import {execFileSync} from "node:child_process"
import {readFileSync, appendFileSync} from "node:fs"
const marks="/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/marks.log"
const dir="/src/safety/erase/"
const oldFiles=["test-s7-model.ts","test-s7-world.ts","test-s7-journal.ts","s7-cases.test.ts"]
const flip="UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL"
const failDo="DO $$ BEGIN "+flip+"; COMMIT; "+flip+"; COMMIT; RAISE EXCEPTION 'after two'; END $$"
const chat="if (batch.deleted > 0) {"
const go="const result = await goOnLine(pool);"
const route="const body = parse(CallConsentUpdate, request.body);"
const replica=`const c = await pool.connect()
try {
 await c.query("BEGIN")
 await c.query("SET LOCAL session_replication_role=replica")
 const n=await c.query("${flip}")
 await c.query("COMMIT")
 proof("replica committed "+n.rowCount)
} finally {c.release()}`
const actions={
 do:`try {await pool.query("${failDo}")}catch(e){proof(e.code+" "+e.message);if(e.message!=="after two") throw e}`,
 idle:`try {await pool.query("SELECT 1/0")}catch(e){proof("caught "+e.code);if(e.code!=="22012") throw e}`,
 end:`const c=await pool.connect();try{await c.query("BEGIN");await c.query("${flip}");await c.query("END");proof("END");await c.query("${flip}")}finally{c.release()}`,
 chain:`const c=await pool.connect();try{await c.query("BEGIN");await c.query("${flip}");await c.query("COMMIT AND CHAIN");proof("chained");await c.query("${flip}");await c.query("COMMIT")}finally{c.release()}`,
}
for (const mode of ["queued","normal","control"]) {
 actions[mode]=`const c=await pool.connect()
 try {
   await c.query("BEGIN")
   ${mode==="normal"?"":`await c.query("INSERT INTO file_bytes(file_id,bytes) VALUES ('s7_missing','a')")`}
   const n=await c.query("SELECT coalesce(max(n),0) AS start FROM s7_journal")
   const first=c.query("COMMIT").then(()=> "ok", e=>e.code)
   proof("before second "+c.getTransactionStatus())
   const second=c.query("${mode==="control"?"SELECT 1":failDo.replace("BEGIN ","BEGIN PERFORM pg_sleep(0.15); ")}").then(()=> "ok", e=>e.code+":"+e.message)
   const results=await Promise.all([first,second])
   const count=await c.query("SELECT count(*) AS changes FROM s7_journal WHERE n>$1 AND t='accounts' AND was->>'receive_calls' <> became->>'receive_calls'",[n.rows[0].start])
   proof(JSON.stringify({results,changes:count.rows[0].changes,after:c.getTransactionStatus()}))
   if(results[0]!=="${mode==="normal"?"ok":"23503"}" || results[1]!=="${mode==="control"?"ok":"P0001:after two"}" || Number(count.rows[0].changes)!==${mode==="control"?0:24}) throw Error("unexpected setup")
 }finally{c.release()}`
}
function project(name){
 const [version,kind]=name.split("-")
 const model=["micro800","micro1","replica","probe"].includes(kind)
 const decline=["missing","pending","used"].includes(kind)
 const plugin={name:"review-"+name,enforce:"pre",transform(code,id){
   const path=id.split("?")[0]
   const file=path.split("/").at(-1)
   const erase=path.endsWith(dir+file)
   let body=code
   let hit=false
   if(kind==="witness" && erase && file==="test-s7-model.ts"){
     body=execFileSync("git",["show","c6f7b337c8375be51db11d0be1e71750b555b710:projects/yaarian/services/backend/src/safety/erase/test-s7-model.ts"],{encoding:"utf8"})
     hit=true
   }
   if(version==="old" && erase && oldFiles.includes(file)){
     body=execFileSync("git",["show","87863a8449e4d0b6095a4a6455e3e1e8fcc6475a:projects/yaarian/services/backend/src/safety/erase/"+file],{encoding:"utf8"})
     appendFileSync(marks,name+" prior "+file+"\n")
   }
   function change(from,to){
     if(body.split(from).length!==2) throw Error(name+" anchor "+file+" "+from)
     body=body.replace(from,()=>to)
     hit=true
   }
   if(erase && file==="s7-cases.test.ts"){
     if(kind==="witness"){body=readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/queued.txt","utf8");hit=true}
     else if(kind==="audit"){body=readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/probes.txt","utf8");hit=true}
     else {
       const target=decline?"keeps the mark no":kind==="latest"?"does not put the chat off":"empties the opener"
       change('it("'+target,'it.only("'+target)
     }
   }
   if(erase && file==="chat-step.ts" && actions[kind]) change(chat,chat+"\n"+actions[kind])
   if(erase && file==="main.ts"){
     if(kind==="replica") change(go,replica+"\n"+go)
     if(kind.startsWith("micro")){
       const us=Number(kind.slice(5))
       change(go,`const a=await pool.query("UPDATE erase_line SET line=date_trunc('milliseconds',line)+interval '1900 microseconds' RETURNING line::text")
         const b=await pool.query("UPDATE erase_line SET line=line-interval '${us} microseconds' RETURNING line::text")
         proof(a.rows[0].line+" -> "+b.rows[0].line)
         ${go}`)
     }
   }
   if(kind==="probe" && path.endsWith("/src/consent/routes.ts")) change(route,route+`
     if((await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount){${replica}}`)
   if(decline && path.endsWith("/src/auth/replace.ts")) change("WHEN a.status <> 'closed'\n    AND EXISTS","WHEN EXISTS")
   if(erase && file==="test-s7-world.ts" && ["missing","pending"].includes(kind)){
      const anchor=kind==="missing"?'const reply = await send("POST", "/v1/friend-requests", a,':"if (!answer) return { id };"
      change(anchor,'if(answer==="decline"){proof("skipped");return '+(kind==="missing"?'undefined':'{id}')+'}\n    '+anchor)
   }
   if(erase && file==="ended.ts" && kind==="latest"){
      const anchor="export const endedForGoodAtSql = (friendship: string): string => `LEAST("
      change(anchor,anchor.replace("LEAST","GREATEST"))
   }
   if(erase && file==="test-s7-model.ts" && kind==="clock"){
      const anchor="const before = await snap(db);"
      change(anchor,anchor+'\n      proof("changing non-time");await db.query("'+flip+'");')
   }
   if(hit){
      body+='\nimport {appendFileSync as logProof} from "node:fs";function proof(s){logProof('+JSON.stringify(marks)+','+JSON.stringify(name+" "+file+" ")+'+s+"\\n")} proof("loaded");\n'
   }
   if(body!==code)return {code:body,map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{name,dir:"src",include:["safety/erase/s7-"+(model?"model":"cases")+".test.ts"],testTimeout:60000,hookTimeout:30000}}
}
export default {root:process.cwd(),test:{projects:process.env.PROJECTS.split(",").map(project)}}
