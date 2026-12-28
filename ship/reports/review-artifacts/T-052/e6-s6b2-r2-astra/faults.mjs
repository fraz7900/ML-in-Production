// One Vite project per mutation. Select intact tests by source location, using it.only.
import {readFileSync} from "node:fs"
const cases=[]
function add(name,test,target,needle,replace,focus){
 const file="src/safety/erase/"+test+".test.ts"
 const path="src/"+(target.includes("/")?target.slice(3):"safety/erase/"+target)+".ts"
 const old=readFileSync(path,"utf8")
 const changed=old.replace(needle,()=>replace)
 if(old===changed)throw Error(name+" replacement")
 const original=readFileSync(file,"utf8")
 const idx=original.indexOf(focus)
 if(idx===-1)throw Error(name+" selector")
 const loc=original.lastIndexOf("\n  it",idx)
 if(loc===-1) throw Error(name+" location")
 const selected=original.slice(0,loc+5)+".only"+original.slice(loc+5)
 console.log("selected",name,selected.split("\n").find(x=>x.includes("it.only")))
 cases.push({test:{name,include:[file],allowOnly:true,testTimeout:60000,hookTimeout:30000},plugins:[{
 name:"fault-"+name,enforce:"pre",transform(src,id){
 if(id.endsWith("/"+path))return (file===path?changed.slice(0,loc+5)+".only"+changed.slice(loc+5):changed)+"\nconsole.log('MUTATION LOADED "+name+"')\n"
 if(id.endsWith("/"+file))return selected
 }}]})
}
const report=(name,a,b,f)=>add(name,"report","report",a,b,f)
const moved="what the line has not passed yet",clock="counts in dry-run to where",young="a young room cleanup",day="names the day on which"
report("ahead","row.waiting_for_clock ? [waits","false ? [waits",clock)
report("behind",'if (row.behind)','if (false)',"the clock %s")
report("notReady","const going = ofPairs(callReadySql)",'const going = ofPairs("true")',young)
report("heldParticipants","p.call_id IN (${going})","p.call_id IN (${ofPairs('true')})",young)
report("invertedHeld","NOT (${callReadySql})","(${callReadySql})",young)
report("stored","const COUNTED_TO = \"(SELECT GREATEST(line, statement_timestamp() - interval '48 hours') FROM erase_line WHERE id = 1)\"","const COUNTED_TO = eraseLineSql",moved)
report("noOps","consentEraseList.tables.map","consentEraseList.tables.slice(1).map",moved)
report("moving","const going = ofPairs(callReadySql)",'const going = ofPairs(callReadySql).replaceAll("statement_timestamp()","clock_timestamp()")',"counts all of dry-run")
report("m1",'${lineBehindSql(NOW)} OR ','false OR ',clock)
report("m2","(row.would_move_hours ?? 0)","(0)",clock)
report("m6","count(DISTINCT c.id)","count(c.id)","counts a call as waiting")
add("m9","report","ended","sign_in_kept_until < statement_timestamp() - interval '1 hour'","sign_in_kept_until < statement_timestamp()",day)
report("m14",'const NOW = "statement_timestamp()"','const NOW = "now()"',"judges every count")
report("m17","AND a.erased_at IS NULL GROUP","GROUP",day)
add("guard39","f6d","ended","${ended} <= statement_timestamp() - interval '48 hours'","${ended} <= statement_timestamp() - interval '39 hours'","750: check")
add("guardCheckOnly","f6d","report",'dueForChatEraseSql("f")','dueForChatEraseSql("f").replace("48 hours","39 hours")',"750: check")
add("slow","report","report.test",'running = erase("dry-run");','await new Promise(r=>setTimeout(r,2300)); running = erase("dry-run");',"counts all of dry-run")
add("mixup","app-wiring","../app","mode: config.ERASING","mode: config.ERASING==='all'?'chats':config.ERASING","creates with config")
add("empty","loop","../config",'ERASING: z.enum(["off", "chats", "all"]).optional()', 'ERASING: z.preprocess(x=>x===""?"all":x,z.enum(["off","chats","all"]).optional())',"only the exact word")
const loop=(name,target,a,b,f)=>add(name,"loop-all",target,a,b,f)
loop("extraQuestion","loop","if (stopped) return;\n      try","if (stopped && word !== 'erase_late') return;\n      try","asks no further question")
loop("stopFirst","loop","if (stopped) return; // before","if (false) return; // before","asks no further question")
loop("stampSkew","all-queues","720 - 24","720 - 22","an account whose profile is erased")
loop("deletionSkipped","all-queues",'WHERE ${latePairSql','WHERE f.removed_at IS NOT NULL AND ${latePairSql',"a pair ended by a deletion")
loop("roomEvenYoung","call-step",'WHERE ${dueForChatEraseSql("f", line)}','WHERE f.removed_at IS NOT NULL',"no room word for a pair")
loop("liveRoom","call-step",'JOIN friendships f ON f.id = c.friendship_id','JOIN friendships f ON f.id = c.friendship_id AND c.state <> \'accepted\'',"the room word for a call")
loop("multiCall","all-queues",'${callNotHeldSql("f")}','(${callNotHeldSql("f")} AND (SELECT count(*) FROM calls WHERE friendship_id=f.id)=1)',"free call although")
add("siblings","last-step","last-step","DELETE FROM friendships f WHERE f.id = $1","DELETE FROM friendships f WHERE (f.id=$1 OR EXISTS(SELECT 1 FROM friendships g WHERE g.id=$1 AND (g.account_a=f.account_a OR g.account_b=f.account_b)))","takes only the row")
// tsx child transforms are also installed at load time, by its own Node loader after --import tsx.
function childFault(name,test,needle,replace,focus) {
 const hook=`import {registerHooks} from 'node:module'
 registerHooks({load(url,ctx,next){
 const r=next(url,ctx)
 if(!url.endsWith('/src/index.ts')) return r
 let code=String(r.source)
 let changed=code.replace(new RegExp(${JSON.stringify(needle)}),${JSON.stringify(replace)})
 if(code===changed)throw Error("mutation did not match")
 if(process.env.ERASING==="all")process.stdout.write("LOADED ${name}\\n")
 return {...r,source:changed}
 }})`
 const file="src/safety/erase/"+test+".test.ts"
 const src=readFileSync(file,"utf8")
 const loc=src.lastIndexOf("\n  it",src.indexOf(focus))
 const only=src.slice(0,loc+5)+".only"+src.slice(loc+5)
 const selected=only.replace('"tsx", "src/index.ts"', '"tsx", "--import", "data:text/javascript;base64,'+Buffer.from(hook).toString("base64")+'", "src/index.ts"')
 if(only===selected||loc===-1)throw Error(name)
 const logged=test==="app-wiring"?selected.replace('child.kill("SIGTERM");','console.log(out);child.kill("SIGTERM");'):selected.replace("expect(start({})).", 'console.log(start({ ERASING:"all" }).stdout);expect(start({})).')
 cases.push({test:{name,include:[file],allowOnly:true},plugins:[{name,enforce:"pre",transform(src,id){if(id.endsWith("/"+file))return logged}}]})
}
childFault("childOff","app-wiring","config\\s*=\\s*readConfig\\(\\)","config=readConfig();config.ERASING='off'","the real server starts")
childFault("prodRejectAll","f6b","config\\s*=\\s*readConfig\\(\\)","config=readConfig();if(config.ERASING==='all')throw Error()","refuses to start %s")
childFault("badExit","app-wiring","const shutdown\\s*=","process.prependListener('SIGTERM',()=>process.exit(7));const shutdown=","the real server starts")
childFault("missingAllowed","f6b","if\\s*\\(config.erasingSettingMissing\\)","if(false)","refuses to start %s")
// A check-only fault must keep the missing-setting process stdout clean. Print a marker for the changed branch only.
// Stand a same-database peer with the old fixed name behind the lock. Check the selector before termination.
for(const old of [false,true]){
 const name=old?"oldCut":"safeCut", file="src/safety/erase/report.test.ts"
 const src=readFileSync(file,"utf8")
 const where=src.match(/WHERE application_name = .*?wait_event_type = 'Lock'/)[0]
 const body=src.replace('it.each(["check", "dry-run"] as const)("ends %s in erase_failed','it.only.each(["check", "dry-run"] as const)("ends %s in erase_failed')
 .replace('child = spawn(process',`
 const peer=await world.pool.connect()
 await peer.query("select set_config('application_name',$1,false)",['report_cut_'+command])
 const waiting=peer.query('select 1 from friendships').finally(()=>peer.release(true))
 waiting.catch(()=>{})
 await vi.waitFor(async()=>expect(await sql("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND wait_event_type='Lock'",["report_cut_"+command])).toHaveLength(1))
 console.log("MUTATION LOADED ${name}, old peer waiting")
 expect(await sql("SELECT pid FROM pg_stat_activity ${where}",[${old?'"report_cut_"+command':'name'}])).toHaveLength(0)
 child = spawn(process`)
 cases.push({test:{name,include:[file],allowOnly:true},plugins:[{name,enforce:"pre",transform(src,id){if(id.endsWith("/"+file))return body}}]})
}
export default {test:{projects:cases}}
