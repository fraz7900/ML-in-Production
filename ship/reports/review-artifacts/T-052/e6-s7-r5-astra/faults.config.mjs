import {execFileSync} from "node:child_process"
import {readFileSync} from "node:fs"
const older={
 "test-s7-model.ts":"f6ddaec046fe1002442951395773ca0adb1993f9:projects/yaarian/services/backend/src/safety/erase/test-s7-model.ts",
 "test-s7-journal.ts":"f6ddaec046fe1002442951395773ca0adb1993f9:projects/yaarian/services/backend/src/safety/erase/test-s7-journal.ts"
}
const flip="UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL"
const act="DO $$ BEGIN PERFORM pg_sleep(0.08); "+flip+"; COMMIT; "+flip+"; COMMIT; RAISE EXCEPTION 'two commits'; END $$"
const queued=`
 const c=await pool.connect()
 try{
  await c.query("BEGIN")
  await c.query("INSERT INTO file_bytes(file_id,bytes) VALUES ('absent_parent','z')")
  const mark=(await c.query("SELECT max(n) AS n FROM s7_journal")).rows[0].n
  const failed=c.query("COMMIT").catch(e=>e.code)
  const status=c.getTransactionStatus()
  const hidden=c.query("${act}").catch(e=>e.code)
  const result=await Promise.all([failed,hidden])
  const edits=(await c.query("SELECT count(*)::int AS n FROM s7_journal WHERE n>$1 AND t='accounts' AND was->>'receive_calls' <> became->>'receive_calls'",[mark])).rows[0].n
  proof({status,result,edits})
  if(status!=="T"||result.join()!=="23503,P0001"||edits!==24) throw Error("did not reproduce commits")
 }finally{c.release()}`
const actions={
 queued,
 doError:`await pool.query("${act}").catch(e=>proof(e.code))`,
 chain:`const c=await pool.connect()
 try{await c.query("BEGIN");await c.query("${flip}");await c.query("COMMIT AND CHAIN");await c.query("${flip}");await c.query("COMMIT");proof("two commits")} finally{c.release()}`,
}
const alarm=`if(!globalThis.r5once){
 globalThis.r5once=true
 const c=await options.pool.connect()
 try{
   await c.query("BEGIN")
   await c.query("INSERT INTO file_bytes(file_id,bytes) VALUES ('absent_parent','z')")
   const x=c.query("COMMIT").catch(e=>e.code)
   const y=c.query("SELECT 42").then(r=>r.rows[0],e=>e.code)
   proof(await Promise.all([x,y]))
 }finally{c.release()}
}`
function project(name){
 const [version,fault,file]=name.split("-")
 const plugin={name,enforce:"pre",transform(source,id){
 const path=id.split("?")[0], base=path.split("/").at(-1)
 if(!path.includes("/services/backend/src/safety/erase/"))return
 let code=source
 if(version==="old" && older[base])code=execFileSync("git",["show",older[base]],{encoding:"utf8"})
 function change(anchor,value){
   if(code.split(anchor).length!==2)throw Error(name+" anchor "+anchor)
   code=code.replace(anchor,()=>value)
 }
 if(base==="s7-cases.test.ts"){
  if(fault==="probes")code=readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/t052-s7r5-a/probes.txt","utf8")
  else {
   const title=fault==="latest"?"does not put the chat off":fault==="decline"?"keeps the mark no":"empties the opener"
   change('it("'+title,'it.only("'+title)
  }
 }
 if(base==="s7-model.test.ts"&&fault==="alarm") change('it("says late','it.only("says late')
 if(base==="chat-step.ts"&&actions[fault])change("if (batch.deleted > 0) {","if (batch.deleted > 0) {"+actions[fault])
 if(base==="loop.ts"&&fault==="alarm")change("const moved = await advanceLine(options.pool);",alarm+"\nconst moved = await advanceLine(options.pool);")
 if(base==="test-s7-model.ts"&&fault==="noReplica")change('await db.query("SET LOCAL session_replication_role = replica");','proof("no replica");')
 if(base==="ended.ts"&&fault==="latest")change("export const endedForGoodAtSql = (friendship: string): string => `LEAST(","export const endedForGoodAtSql = (friendship: string): string => `GREATEST(")
 if(base==="test-s7-world.ts"&&fault==="decline")change("if (!answer) return { id };",'if (answer==="decline"){proof("pending");return {id}} if (!answer) return { id };')
 if(code===source)return
 process.stderr.write("LOADED "+name+" "+base+"\n")
 return {code:code+'\nfunction proof(detail){process.stderr.write("PROOF '+name+' "+JSON.stringify(detail)+"\\n")}\n',map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{name,dir:"src",include:[file==="model"?"safety/erase/s7-model.test.ts":file==="worlds"?"safety/erase/s7-worlds.test.ts":"safety/erase/s7-cases.test.ts"],testTimeout:60000,hookTimeout:30000}}
}
export default {test:{fsModuleCache:false,projects:["old-queued-cases","new-queued-cases","old-noReplica-cases","new-noReplica-cases","new-alarm-model","new-alarm-worlds","new-alarm-cases","new-doError-cases","new-chain-cases","new-latest-cases","new-decline-cases","new-probes-cases"].map(project)}}
