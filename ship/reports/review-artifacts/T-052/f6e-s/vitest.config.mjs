import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
const mode=process.env.CASE
const scratch=resolve('data/f6e-s')
const root=resolve('projects/yaarian/services/backend')
const prior=file=>execFileSync('git',['show','2250a4c2:projects/yaarian/services/backend/src/'+file],{encoding:'utf8'})
const plant={
 oldPlus:['db.ts','statement_timeout = ${rem}', 'statement_timeout = ${rem+150}'],
 plus:['db.ts','statement_timeout = ${effectiveCap}', 'statement_timeout = ${effectiveCap+(inCommitCheck?150:0)}'],
 lateCaller:['db.ts','if (!expiry && !discard) await rollbackBeforeCommit();','if (!expiry && !discard) await rollbackBeforeCommit(); await new Promise(r=>setTimeout(r,550));'],
 wrongError:['db.ts','if (!expiry && !discard) await rollbackBeforeCommit();','if (!expiry && !discard) await rollbackBeforeCommit(); if (error.code==="57014") throw Error("Query read timeout");'],
 noLateRollback:['db.ts','if (deadline !== undefined && performance.now() > deadline) {\n      if (inCommitCheck) await rollbackBeforeCommit();','if (deadline !== undefined && performance.now() > deadline) {'],
 wrongMonth:['safety/erase/loop.ts','YYYY-MM-DD','YYYY-DD-MM'],
 firstAge:['safety/erase/loop.ts','AND ${dueForChatEraseSql("f")}\n       ORDER BY ${ended}',"AND ${ended} < (SELECT line FROM erase_line WHERE id=1)\n       ORDER BY ${ended}"],
 equal:['safety/erase/chat-step.ts','AND ${dueForChatEraseSql("f")}\n         AND NOT EXISTS','AND ${dueForChatEraseSql("f").replace(" < ", " <= ")}\n         AND NOT EXISTS'],
 lateSet:['db.ts','if (rem !== undefined && rem <= 0) {\n        if (inCommitCheck) await rollbackBeforeCommit();','if (rem !== undefined && rem <= 0) {'],
 shortHour:['safety/erase/loop.ts','HH24:MI','HH12:MI'],
 stale:['db.ts','await query("SET CONSTRAINTS ALL IMMEDIATE");','await runRaw({text:"SET LOCAL statement_timeout = "+remainingMs()},1000);']
}
const [target,from,to]=plant[mode]??['db.ts']
export default {root,cacheDir:scratch+'/cache/'+mode,test:{fsModuleCache:false,cache:false,maxWorkers:1,fileParallelism:false,testTimeout:30000},
plugins:[{name:'review',enforce:'pre',transform(code,path){
 if(mode.startsWith('old')&&path.endsWith('/src/safety/erase/f6d.test.ts'))return {code:prior('safety/erase/f6d.test.ts'),map:null}
 if(!path.endsWith('/src/'+target))return
 if(mode.startsWith('old')||mode==='replay')code=prior('db.ts')
 if(from){
 if(code.split(from).length!==2)throw Error('mismatch '+mode)
 code=code.replace(from,()=>to)
 }
 const mark='import {appendFileSync as logMark} from "node:fs";logMark('+JSON.stringify(scratch+'/marks.log')+','+JSON.stringify(mode+' '+target+'\n')+');\n'
 return {code:mark+code,map:null}
}}]}
