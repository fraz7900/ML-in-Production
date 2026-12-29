import {readFileSync} from "node:fs"
const dir="src/safety/erase/"
const file=n=>dir+n+".test.ts"
const scratch=n=>readFileSync("../../../../data/t052-s6r3-a/"+n+".ts","utf8")
const projects=[]
function sub(s,a,b){
 if(!s.includes(a))throw Error("missing "+a)
 return s.replace(a,()=>b)
}
function project(name,test,edit,prod){
 projects.push({test:{name,include:["**/safety/erase/"+test+".test.ts"],allowOnly:true,hookTimeout:30000,testTimeout:60000},plugins:[{
  name,enforce:"pre",transform(s,id){
   let next
   if(id.endsWith("/"+file(test)))next=edit(s)
   if(prod && id.endsWith("/"+dir+"report.ts"))next=sub(s,...prod)
   if(next)return next+"\nconsole.log('LOADED "+name+" "+id.split("/").pop()+"')\n"
  }
 }]})
}
const focus=(s,str)=>{
 const ix=s.indexOf(str),at=s.lastIndexOf("\n  it",ix)
 if(ix<0||at<0)throw Error(str)
 return s.slice(0,at+5)+".only"+s.slice(at+5)
}
project("restore","report",()=>scratch("restore").replaceAll('"dist/','"../../../../data/t052-s6r3-a/dist/'))
project("bounds","report",s=>s.slice(0,s.lastIndexOf("});"))+scratch("bounds")+"\n});")
const check="judges every count",dry="counts all of dry-run",many="though one turn takes"
const both=s=>focus(focus(s,check),dry)
const trials=s=>sub(s,"if (early) return report;",'console.log({ahead,early},report.lines.slice(0,6)); if(early)return report;')
project("retry","report",s=>sub(trials(both(s)),"running = start();","if(ahead===2)await new Promise(r=>setTimeout(r,2300)); running=start();"))
project("gap","report",s=>sub(trials(both(s)),"await set(ahead);","await set(ahead); if(ahead===2)await new Promise(r=>setTimeout(r,2300));"))
project("slowObserver","report",s=>sub(trials(focus(s,dry)),"running = start();","running=start(); if(ahead===2)await new Promise(r=>setTimeout(r,2300));"),
 ["const going = ofPairs(callReadySql)",'const going = globalThis.alreadyRan ? ofPairs(callReadySql) : ofPairs(callReadySql).replaceAll("statement_timestamp()", "clock_timestamp()");globalThis.alreadyRan=true'])
project("movingCheck","report",s=>trials(focus(s,check)),['late: lateChatSql("f", ERASE_LATE_HOURS)','late: lateChatSql("f", ERASE_LATE_HOURS).replaceAll("statement_timestamp()", "clock_timestamp()")'])
project("movingDry","report",s=>trials(focus(s,dry)),["const going = ofPairs(callReadySql)",'const going = ofPairs(callReadySql).replaceAll("statement_timestamp()", "clock_timestamp()")'])
project("guard39","f6d",s=>focus(s,"750: check"),['dueForChatEraseSql("f")','dueForChatEraseSql("f").replace("48 hours","39 hours")'])
const rows="requests: numberSql(\"friend_requests r\", dueForRequestEraseSql(\"r\", COUNTED_TO))"
project("cap","report",s=>focus(s,many),[rows,'requests:"LEAST(500,"+numberSql("friend_requests r",dueForRequestEraseSql("r", COUNTED_TO))+")"'])
project("singleRemainder","report",s=>focus(s,many),[rows,rows+'+" + CASE WHEN (SELECT count(*) FROM friend_requests)=1 THEN 1 ELSE 0 END"'])
function child(name,test,which,body){
 const hook=`import {registerHooks} from 'node:module'
 registerHooks({load(url,ctx,next){
 const r=next(url,ctx)
 if(!url.endsWith('/src/index.ts'))return r
 const src=String(r.source)
 const updated=src.replace(/config\\s*=\\s*readConfig\\(\\)/,()=>${JSON.stringify("config=readConfig();if(config.ERASING==="+JSON.stringify(which)+"){process.getBuiltinModule('fs').writeSync(1,'LOADED CHILD "+name+"\\n');"+body+"}")})
 if(updated===src)throw Error("index mutation failed")
 return {...r,source:updated}
 }})`
 project(name,test,s=>{
 const app=test==="app-wiring"
 s=focus(s,app?(which==="all"?"the real server starts":"the real server with ERASING=off"):"refuses to start %s")
 s=sub(s,'"tsx",','"tsx","--import","data:text/javascript;base64,'+Buffer.from(hook).toString("base64")+'",')
 if(app)return sub(s,'child.kill("SIGKILL");','console.log(out);child.kill("SIGKILL");')
 return sub(s,'expect(start({ ERASING: "all" }).stderr)','const result=start({ ERASING:"all" });console.log(result.stdout);expect(result.stderr)')
 })
}
child("allOff","app-wiring","all","config.ERASING='off'")
child("offChats","app-wiring","off","config.ERASING='chats'")
child("allReject","app-wiring","all","throw Error()")
child("deployedReject","f6b","all","if(process.env.DEPLOY_ENV!=='development')throw Error()")
export default {test:{projects}}
