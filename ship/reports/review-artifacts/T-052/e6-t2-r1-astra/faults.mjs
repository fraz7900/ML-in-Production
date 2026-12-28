import { readFileSync,writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
process.chdir(import.meta.dirname)
process.env.YAARIAN_TEST_DATABASE="yaarian_t052t2a_test"
process.env.YAARIAN_DB_TESTS="1"
const rule='safety/erase/ended', read='calls/routes', action='calls/terminal', token='rooms/mint-precheck'
const faults=[
 ['clock',rule,'ended.at >= ${eraseLineSql}',"ended.at >= clock_timestamp() - interval '48 hours'"],
 ['strict',rule,'ended.at >=','ended.at >'],
 ['read',read,'!row.known ||',''],
 ['action',action,'!call.known ||',''],
 ['token',token,'if (!call.known)','if (false)'],
 ['viewer',rule,'endedAtSql("f", other)','endedAtSql("f", viewer)'],
 ['swap',rule,'caller = ${viewer}','callee = ${viewer}'],
 ['practice',rule,"${call}.kind <> 'friend' OR ",''],
 ['missingline',rule,'ended.at IS NULL OR','${eraseLineSql} IS NULL OR ended.at IS NULL OR'],
 ['key',token,'if (!call.known)',"if (!call.known) await (await import('../db.js')).lockPairKeys(db,[call.caller,call.callee],'shared'); if (!call.known)",'at once'],
 ['probe',token,'if (!call.known)',"if (!call.known) await services.media.probe(callId); if (!call.known)",'asks LiveKit'],
 ['expiry',token,'if (!call.known)','if (!call.known && call.state !== "ringing")','ring left'],
 ['barred','auth/routes','if (isBarred(session) && !whileSuspended)','if (false)','suspended viewer'],
 ['lost-live',read,'if (!live || (viewerId','if (false && (!live || (viewerId','deleted between',true],
 ['lost-terminal',read,'if (!result) throw new HttpError(404','if (!result) throw new HttpError(503','deleted between'],
 ['lost-both',read,'if (!initial || (viewerId','if (!initial) throw new HttpError(503,"internal"); if (!initial || (viewerId','deleted between'],
 ['reopen',rule,'WHERE f.id = ${call}.friendship_id','WHERE f.account_a IN (${call}.caller,${call}.callee) AND f.account_b IN (${call}.caller,${call}.callee)','earlier friendship'],
 ['f7',token,'if (!call.known)','if (false)','F7 case 8']
]
for(const [name,path,from,to,filter,paren] of faults){
 const file='src/'+path+'.ts', original=readFileSync(file,'utf8')
 if(original.split(from).length!==2) throw Error(name)
 let code=original.replace(from,()=>to)
 if(paren)code=code.replace('[id]))) {','[id])))) {')
 const marker='LOADED-'+name
 try{
  writeFileSync(file,code+'\nconsole.error("'+marker+'")\n')
  const res=spawnSync('node_modules/.bin/vitest',['run','--no-fsModuleCache','--maxWorkers=1',name==='f7'?'src/safety/erase/f7-story.test.ts':'src/t2-old-calls.test.ts',...(filter?['-t',filter]:[])],{encoding:'utf8',timeout:90000})
  const log=res.stdout+res.stderr
  writeFileSync(name+'.log',log)
  console.log(name,log.includes(marker),res.status,log.match(/Tests +[^\n]*/)?.[0],log.match(/AssertionError[^\n]*/)?.[0])
 }finally{writeFileSync(file,original)}
}
