import { appendFileSync,readFileSync,writeFileSync } from "node:fs"
import {spawnSync} from "node:child_process"
import {FAULTS} from "./faults.mjs"
import path from "node:path"
const home=import.meta.dirname
const root=path.join(home,"services/backend")
const file=(name)=>path.join(home,name)
const step="safety/erase/chat-step.ts",loop="safety/erase/loop.ts", db="db.ts"
const guard='${dueForChatEraseSql("f")}'
const weak='(${endedForGoodAtSql("f")} < ${eraseLineSql})'
const faults={
 list:[loop,guard,weak],
 listOnly:[loop,guard,weak],
 count:[step,guard,weak,1],
 countAfter:[step,guard,weak,3],
 final:[step,guard,weak,2],
 del:[step,guard,weak,0],
 atLine:[step,guard,weak.replace(' < ',' <= '),2],
 equalOnly:[step,guard,guard.slice(0,-1)+'.replace(" < "," <= ")}',2],
 insertAgain:['safety/routes.ts','VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,','VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN EXISTS(SELECT 1 FROM friendships f WHERE f.removed_at < ${eraseLineSql} AND f.account_a IN ($2,$3) AND f.account_b IN ($2,$3)) THEN NULL ELSE $11 END,$12,'],
 reverse:[loop,'${ended} ASC','${ended} DESC'],
 noTx:[step,', transactionTimeoutMs: CHAT_ERASE_BUDGET_MS',''],
 ignoreWait:[loop,'        return;\n      }\n    } catch','      }\n    } catch'],
 expiredPage:[loop,'if (stopped || now() - started >= budgetMs) return;',''],
 lateOff:["logging.ts",'...NOTICE_CODES,','...NOTICE_CODES.filter(c=>c!=="erase_late"),'],
 rank:[loop,"COALESCE(fail.ord, 0) ASC, ",""],
 evict:[loop,'failedOrder.size > maxFailedTracked','false'],
 staleCommit:[db,'isControl ? rem :','isControl ? cap :'],
 noSet:[db,'rem !== undefined && !isControl','false'],
 lateSet:[db,'if (rem !== undefined && rem <= 0) expireNow();','',1],
 rollback:[db,'markDiscard(rbError);',''],
 truncate:['safety/erase/line.ts','GREATEST(j.line, j.target)',"GREATEST(j.line,date_trunc('milliseconds',j.target))"],
 noWaitLate:[loop,'if (options.mode === "chats")','if (false)']
}
export default {
 root, cacheDir:file('mut-cache'),server:{fs:{strict:false}},
 test:{fsModuleCache:false,maxWorkers:1,fileParallelism:false,testTimeout:20000,hookTimeout:20000},
 plugins:[{name:'single',enforce:'pre',transform(code,p){
  const id=process.env.MY_FAULT
  const {file:old,from,to}=FAULTS[id]??{}
  const [target,match,replacement,index=0]=faults[id]??[old,from,to]
  if(!p.endsWith('/src/'+target))return
  const parts=code.split(match)
  if(parts.length<index+2)throw Error('missing '+id)
  let changed=parts.slice(0,index+1).join(match)+replacement+parts.slice(index+1).join(match)
  if(id==='listOnly')changed=changed.replace('import { dueForChatEraseSql, endedForGoodAtSql }','import { dueForChatEraseSql, endedForGoodAtSql, eraseLineSql }')
  if(target===step && match===guard)changed=changed.replace('import { dueForChatEraseSql }','import { dueForChatEraseSql, endedForGoodAtSql, eraseLineSql }')
  return {code:changed+'\nimport {appendFileSync as writeMarker} from "node:fs";writeMarker('+JSON.stringify(file("marks.log"))+','+JSON.stringify(id+' '+target+'\n')+');\n',map:null}
 }}]
}
if(process.argv[1]?.endsWith('/mutate.mjs')){
 if(process.env.YAARIAN_TEST_DATABASE!=='yaarian_f6rs_test')throw Error()
 for(const id of process.argv.slice(2)){
 let test="f6b-hold",pattern="."
 if(['list','count','countAfter','atLine','noTx','stepNoBudget','ignoreWait'].includes(id)){
 test="f6b-hold f6c.test chat-step loop.test closings"
 pattern="boundary|598:|erases 1,200|oldest|two steps|two loops|block before|failing pair|advances line|477"
 }
 if(['del','final','truncate'].includes(id)){test="f6c.test";pattern=id==='truncate'?'546:':'598:'}
 if(['count','countAfter','atLine','equalOnly'].includes(id)){test="f6b-hold f6c.test chat-step";pattern="boundary|598:|erases 1,200|appears"}
 if(id==='insertAgain')pattern="real POST"
 if(['list','listOnly','ignoreWait'].includes(id)){test="f6b-hold f6c.test loop.test f6b.test";pattern="598:|oldest|advances line|writes erase"}
 if(['noTx','stepNoBudget'].includes(id)){test="f6c.test f6c-ab chat-step";pattern="578:|578 COMMIT|erases 1,200|block before"}
 if(id.startsWith('app'))test='app-wiring'
 if(id.startsWith('forGood')){test='ended.test f6b-hold';pattern='all 7|permanent-end'}
 if(['reverse','loopOffErases'].includes(id))pattern="oldest"
 if(['reportAfterLine','callAfterLine'].includes(id))pattern="boundary"
 if(id==='stepNoRecount')pattern="appears"
 if(['rank','evict'].includes(id))test='f6c-d'
 if(['lateOff','noWaitLate','expiredPage','loopLate100'].includes(id)){test='f6b.test';pattern='writes erase|after selecting|late|stopped|stop'}
 if(['staleCommit','noSet','lateSet','rollback'].includes(id))test='f6c-ab'
 if(id==='staleCommit')pattern='578 COMMIT'
 if(id==='noSet')pattern='B: lowers'
 if(id==='expiredPage')pattern='if closed'
 const env={...process.env,MY_FAULT:id}
 const res=spawnSync(file('node_modules/.bin/vitest'),['run','--config',file('mutate.mjs'),...test.split(' ').map(x=>'src/safety/erase/'+x),'-t',pattern],{cwd:root,env,timeout:58000,encoding:'utf8'})
 const out=res.stdout+res.stderr
 writeFileSync(file('mut-'+id+'.log'),out)
 const status=[id,res.status,out.match(/Tests +.*$/m)?.[0],out.match(/(?:AssertionError|Error): .+$/m)?.[0]].join(' ')
 console.log(status)
 appendFileSync(file('mutants.log'),status+'\n')
 }
}
