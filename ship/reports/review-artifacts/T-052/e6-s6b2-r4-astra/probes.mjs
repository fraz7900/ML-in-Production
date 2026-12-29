import {readFileSync} from "node:fs"
const projects=[]
function change(s,a,b){
 if(!s.includes(a))throw Error("missing source "+a)
 return s.replace(a,()=>b)
}
function trial(name,test,report=s=>s){
 projects.push({test:{name,include:["**/safety/erase/report.test.ts"],allowOnly:true,hookTimeout:30000,testTimeout:60000},plugins:[{
  name,enforce:"pre",transform(s,id){
   if(!id.endsWith("/safety/erase/report.test.ts")&&!id.endsWith("/safety/erase/report.ts"))return
   const next=id.endsWith(".test.ts")?test(s):report(s)
   if(next!==s)return next+"\nconsole.log('LOADED "+name+" "+id.split("/").pop()+"')\n"
  }
 }]})
}
trial("measure",s=>s.slice(0,s.lastIndexOf("});"))+readFileSync(new URL("measure.ts",import.meta.url),"utf8")+"\n});")
function focus(s,which){
 for(const what of which){
  const label=what==="c"?"judges every count":"counts all of dry-run"
  s=change(s,'it("'+label,'it.only("'+label)
 }
 s=change(s,"SELECT a.query_start <", "SELECT a.query_start::text AS observed, a.query_start = $1 AS equal, a.query_start <")
 s=change(s,"early = seen!.early;","early = seen!.early; console.log({ahead,hour,after,seen})")
 return change(s,"const seen = counts(await running);","const actual=await running;const seen=counts(actual);console.log({ahead,early,seen,lines:actual.lines.slice(0,6)})")
}
const logTime=s=>change(change(s,'SELECT ${list.join(", ")}','SELECT statement_timestamp()::text AS measured, ${list.join(", ")}'),
 'if (!row) throw','console.log("statement time",row?.measured); if (!row) throw')
const pause=(s,at,before=false,when="ahead===2",ms="2300")=>{
 const wait=" if("+when+")await new Promise(r=>setTimeout(r,"+ms+")); "
 return change(s,at,before?wait+at:at+wait)
}
const lock='await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");'
for(const [name,at,before,which] of [
 ["preSeed","await set(hour);",true,"c"],
 ["postSeed","await set(hour);",false,"cd"],
 ["preLock",lock,true,"d"],
 ["preLook","running = start();",false,"cd"]
])trial(name,s=>pause(focus(s,which),at,before),logTime)
trial("allLate",s=>pause(focus(s,"c"),"running = start();",true,"true","ahead*1000+180"))
// Model exact equality deterministically. Freeze only the first check's statement clock at the fixture instant.
// Both query_start == hour and a later query_start take early=false. Keep the real predicates intact.
trial("exact",s=>pause(change(focus(s,"c"),"await set(hour);","await set(hour);globalThis.exact=hour.toISOString();"),"running = start();",true),
 s=>change(s,'const row = await one<T>(db, `SELECT ${list.join(", ")}`);',`
 let query="SELECT "+list.join(", ")
 if(globalThis.exact){
  console.log("fixed instant",globalThis.exact)
  query=query.replaceAll("statement_timestamp()","'"+globalThis.exact+"'::timestamptz")
  globalThis.exact=null
 }
 const row=await one<T>(db,query);`))
// Independent faults. One count moves, or one count ignores the hour on a discarded run.
trial("movingMessages",s=>pause(focus(s,"d"),"running = start();"),
 s=>change(s,'WHERE ${chatPairs})','WHERE ${chatPairs.replaceAll("statement_timestamp()", "clock_timestamp()")})'))
trial("missingLateConsent",s=>pause(focus(s,"c"),"running = start();",true),
 s=>change(s,"return row;",'if(!globalThis.skipped){globalThis.skipped=true;row.consents_late.n=0}return row;'))
// A discarded run undercounts all four alike.
trial("equalWrong",s=>pause(focus(s,"c"),"running = start();",true),
 s=>change(s,"return row;",'if(!globalThis.skipped){globalThis.skipped=true;for(const k of ["chats","requests","consents","calls"])row[k+"_late"].n=0}return row;'))
// Test the same one-second delay in the chat predicate with the old and new wait lengths.
const delayChat=s=>change(s,'lateChatSql("f", ERASE_LATE_HOURS)',`lateChatSql("f", ERASE_LATE_HOURS).replace("60 hours", "60 hours 1.6 seconds")`)
trial("delayedChat",s=>focus(s,"c"),delayChat)
trial("oldDelayedChat",s=>{
 const old=readFileSync(new URL("old-test.txt",import.meta.url),"utf8")
 return change(old,'it("judges every count','it.only("judges every count')
},delayChat)
export default {test:{projects}}
